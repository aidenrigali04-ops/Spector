import Anthropic, { NotFoundError, toFile } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { FIXED_ROLES, PROVIDER_MODELS, WEB_SEARCH_USD_PER_REQUEST } from "../profiles";
import { estimateInputTokens, FALLBACK_HOPS, meteredCall, meteredFetch, StreamUsage, type AttemptUsage } from "../spend/meter";
import type { SpendLedger } from "../spend/ledger";
import type { DocumentFileStore } from "./files";
import {
  BrainError,
  statusText,
  type AccessCheck,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
  type TextModel,
  type TextRequest,
  type TextResult,
  type UserContent,
} from "./types";

/** Models that accept server-side refusal fallbacks. Haiku 5.5 has none. */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([PROVIDER_MODELS.opus, PROVIDER_MODELS.sonnet]);

type ParseFn = Anthropic["beta"]["messages"]["parse"];
type StreamFn = Anthropic["beta"]["messages"]["stream"];

/**
 * The production client. `maxRetries: 0`: the SDK would otherwise retry timeouts, 408, 409, 429 and 5xx inside
 * one metered call, and a retried request can be billed more than once. Retries belong to callers, where each
 * attempt is its own metered call. Credentials come from the environment. It sends with `meteredFetch`, so a
 * failure before a request leaves is known to be unbilled.
 */
export function createAnthropicClient(opts: { apiKey?: string } = {}): Anthropic {
  return new Anthropic({ ...opts, maxRetries: 0, fetch: meteredFetch });
}
type ParsedResponse = Awaited<ReturnType<ParseFn>>;
type Params = Parameters<ParseFn>[0];

/**
 * The largest output budget a structured answer waits for in one response. Above it the SDK refuses a
 * non-streamed request (it could outlast its 10-minute timeout), so the answer is streamed and the final
 * message read instead: the same request, the same result.
 */
export const NONSTREAMED_MAX_TOKENS = 21_000;

const ephemeral = { cache_control: { type: "ephemeral" as const } };

/** The system layers as text blocks, a cache mark on each cached layer. */
function systemBlocks(system: StructuredRequest<unknown>["system"]): Params["system"] {
  return system.map((layer) => ({ type: "text" as const, text: layer.text, ...(layer.cache ? ephemeral : {}) }));
}

/**
 * The user turn: a string as is; blocks in order, text as text blocks and a stored file as a document block by
 * its file id, a cache mark where a block asks for one.
 */
function userContent(user: UserContent): string | Anthropic.Beta.Messages.BetaContentBlockParam[] {
  if (typeof user === "string") return user;
  return user.map((b) =>
    b.type === "text"
      ? { type: "text" as const, text: b.text, ...(b.cache ? ephemeral : {}) }
      : b.type === "image"
        ? {
            type: "image" as const,
            source: { type: "base64" as const, media_type: b.mediaType, data: b.data },
            ...(b.cache ? ephemeral : {}),
          }
        : { type: "document" as const, source: { type: "file" as const, file_id: b.ref }, ...(b.cache ? ephemeral : {}) },
  );
}

/** Whether a request writes to the cache: a cached system layer or a marked user block. */
function writesCache(req: Pick<StructuredRequest<unknown>, "system" | "user">): boolean {
  return req.system.some((l) => l.cache) || (typeof req.user !== "string" && req.user.some((b) => b.cache === true));
}

/** Input tokens reserved for one web search's results (they are added to the input the model reads). */
const WEB_SEARCH_RESULT_TOKENS = 30_000;

/** The usage a result reports. */
function resultUsage(u: ParsedResponse["usage"]) {
  return {
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
  };
}

/** Billed usage: each attempt when the response lists them (a server-side fallback), else the totals. */
function anthropicUsage(response: Pick<ParsedResponse, "usage">): AttemptUsage[] {
  const u = response.usage;
  const tokens = (x: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }) => ({
    inputTokens: x.input_tokens,
    outputTokens: x.output_tokens,
    cacheReadTokens: x.cache_read_input_tokens ?? 0,
    cacheWriteTokens: x.cache_creation_input_tokens ?? 0,
  });
  const iterations = (u.iterations ?? []) as unknown as Array<Parameters<typeof tokens>[0] & { type?: string; model?: string | null }>;
  if (iterations.length === 0) return [tokens(u)];
  // A fallback step that names no model is marked null (priced at the highest listed price); the requested
  // model's own step is left unmarked (priced as requested).
  return iterations.map((i) => ({ ...tokens(i), model: i.model ?? (i.type === "fallback_message" ? null : undefined) }));
}

/**
 * Claude, called directly through the Anthropic SDK (PLAN.md §2): structured outputs, adaptive
 * thinking with explicit effort, prompt caching on the stable system prefix, and server-side
 * refusal fallbacks where the model supports them.
 */
export class AnthropicModel implements StructuredModel, TextModel {
  readonly #parse: ParseFn;
  readonly #stream: StreamFn;
  readonly #spend: SpendLedger | undefined;
  /** The production client (`createAnthropicClient`) tells the meter whether a request left; a test's doesn't. */
  readonly #sendTracked: boolean;

  /**
   * Pass a client in tests; production reads credentials from the environment. Every request goes through
   * the spend ledger (`spend`, else the process ledger from SPECTOR_SPEND_CAP_USD): there is no way around it.
   */
  constructor(given?: Pick<Anthropic, "beta">, spend?: SpendLedger) {
    const client = given ?? createAnthropicClient();
    this.#sendTracked = given === undefined;
    this.#parse = client.beta.messages.parse.bind(client.beta.messages) as ParseFn;
    this.#stream = (client.beta.messages.stream?.bind(client.beta.messages) ?? missingStream) as StreamFn;
    this.#spend = spend;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const { binding } = req;
    if (binding.provider !== "anthropic") throw new BrainError("Wrong provider for AnthropicModel", "config");

    const useFallbacks = FALLBACK_MODELS.has(binding.model);

    const maxTokens = req.maxTokens ?? 16000;
    const inputTokens = estimateInputTokens(req);
    const used = new StreamUsage(inputTokens, writesCache(req), maxTokens);
    let response;
    try {
      response = await meteredCall(
        this.#spend,
        {
          model: binding.model,
          estimate: {
            inputTokens,
            outputTokens: maxTokens,
            cacheWrite: writesCache(req),
            fallbackAttempts: useFallbacks ? FALLBACK_HOPS : 0,
          },
          ...(req.signal ? { signal: req.signal } : {}),
          sendTracked: this.#sendTracked,
          usedSoFar: () => used.soFar(),
        },
        () => {
          const params = {
            model: binding.model,
            max_tokens: maxTokens,
            system: systemBlocks(req.system),
            messages: [{ role: "user" as const, content: userContent(req.user) }],
            thinking: { type: "adaptive" as const },
            output_config: { effort: binding.effort, format: betaZodOutputFormat(req.schema) },
            ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          };
          if (maxTokens <= NONSTREAMED_MAX_TOKENS && req.stream !== true) return this.#parse(params, { signal: req.signal });
          const stream = this.#stream(params, { signal: req.signal });
          used.streaming = true;
          if (req.onText) stream.on("text", (delta) => req.onText?.(delta));
          stream.on("streamEvent", (event) => {
            used.see(event);
            if (event.type === "content_block_start" && event.content_block.type === "fallback") req.onRestart?.();
          });
          return stream.finalMessage();
        },
        anthropicUsage,
      );
    } catch (err) {
      if (err instanceof BrainError) throw err;
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    if (response.stop_reason === "refusal") throw new BrainError("Model declined the request", "refusal");
    if (response.stop_reason === "max_tokens") throw new BrainError("Model output was truncated", "truncated");
    if (response.parsed_output == null) throw new BrainError("Model output did not match the schema", "unparseable");

    const servedByFallback = (response.usage.iterations ?? []).some((i) => i.type === "fallback_message");

    return {
      data: response.parsed_output as T,
      usage: resultUsage(response.usage),
      servedByFallback,
    };
  }

  /**
   * Free text, streamed: each text delta goes to `req.onText` as it arrives. The same rules as `generate`:
   * metered (the worst case reserved from max tokens, the actual usage settled), adaptive thinking with the
   * binding's effort, the system prefix cached, server-side refusal fallbacks where the model has them. A
   * fallback that takes over mid-stream calls `req.onRestart`; the result's text is the serving model's only.
   * An aborted `req.signal` stops the stream.
   */
  async generateText(req: TextRequest): Promise<TextResult> {
    const { binding } = req;
    if (binding.provider !== "anthropic") throw new BrainError("Wrong provider for AnthropicModel", "config");
    const useFallbacks = FALLBACK_MODELS.has(binding.model);
    const maxTokens = req.maxTokens ?? 16000;
    // Each web search puts its results into the input and carries a fee: both are reserved at their most.
    const searches = Math.max(0, Math.floor(req.webSearch?.maxUses ?? 0));
    // The prompt is read again after each search, and each search's results by every pass after it.
    const inputTokens =
      estimateInputTokens({ system: req.system, user: req.user, schema: z.string() }) * (searches + 1) +
      ((searches * (searches + 1)) / 2) * WEB_SEARCH_RESULT_TOKENS;
    const used = new StreamUsage(inputTokens, writesCache(req), maxTokens);
    used.streaming = true;
    let message;
    try {
      message = await meteredCall(
        this.#spend,
        {
          model: binding.model,
          estimate: {
            inputTokens,
            outputTokens: maxTokens,
            cacheWrite: writesCache(req),
            fallbackAttempts: useFallbacks ? FALLBACK_HOPS : 0,
            ...(searches > 0 ? { extraUsd: searches * WEB_SEARCH_USD_PER_REQUEST } : {}),
          },
          ...(req.signal ? { signal: req.signal } : {}),
          sendTracked: this.#sendTracked,
          // A stopped call with searches allowed keeps the worst case: the searches already run are not counted here.
          usedSoFar: () => (searches > 0 ? null : used.soFar()),
        },
        () => {
          const stream = this.#stream(
            {
              model: binding.model,
              max_tokens: maxTokens,
              system: systemBlocks(req.system),
              messages: [{ role: "user", content: userContent(req.user) }],
              thinking: { type: "adaptive" },
              output_config: { effort: binding.effort },
              ...(searches > 0 ? { tools: [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: searches }] } : {}),
              ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
            },
            { signal: req.signal },
          );
          stream.on("text", (delta) => req.onText?.(delta));
          stream.on("streamEvent", (event) => {
            used.see(event);
            if (event.type === "content_block_start" && event.content_block.type === "fallback") req.onRestart?.();
          });
          return stream.finalMessage();
        },
        (response) => {
          const parts = anthropicUsage(response);
          const ran = response.usage.server_tool_use?.web_search_requests ?? 0;
          if (ran > 0 && parts[0]) parts[0] = { ...parts[0], extraUsd: ran * WEB_SEARCH_USD_PER_REQUEST };
          return parts;
        },
      );
    } catch (err) {
      if (err instanceof BrainError) throw err;
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    if (message.stop_reason === "refusal") throw new BrainError("Model declined the request", "refusal");
    if (message.stop_reason === "max_tokens") throw new BrainError("Model output was truncated", "truncated");
    // A turn the server paused mid-search (`pause_turn`) is not resumed: its text so far is the answer.
    const types: string[] = message.content.map((b) => b.type);
    // After a web search, only what was written once the last results were read: a line before a search
    // ("I'll look for…") is not part of the answer.
    const lastResult = searches > 0 ? types.lastIndexOf("web_search_tool_result") : -1;
    const text = message.content
      .slice(Math.max(types.lastIndexOf("fallback"), lastResult) + 1)
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("");
    return {
      text,
      usage: resultUsage(message.usage),
      servedByFallback: (message.usage.iterations ?? []).some((i) => i.type === "fallback_message"),
    };
  }
}

/**
 * A chat's documents stored with the Files API: uploaded once as plain text, sent by file id on later turns
 * (`UserBlock` "file"), deleted with the chat. File operations are free, so they are not metered. Every file
 * gets the same name: the document's own name never leaves Spector. Failures are provider errors with no detail
 * (the provider's message could echo a file id). Credentials come from the environment, as for the model.
 */
export class AnthropicFileStore implements DocumentFileStore {
  readonly #files: Pick<Anthropic["files"], "upload" | "delete" | "retrieveMetadata">;

  constructor(client: Pick<Anthropic, "files"> = createAnthropicClient()) {
    this.#files = client.files;
  }

  async put(content: string, signal?: AbortSignal): Promise<string> {
    try {
      const file = await toFile(Buffer.from(content, "utf8"), "document.txt", { type: "text/plain" });
      const uploaded = await this.#files.upload({ file }, signal ? { signal } : undefined);
      return uploaded.id;
    } catch (err) {
      throw new BrainError("Storing the document failed", "provider", { cause: err });
    }
  }

  /** False only when the provider says the file is gone (404); any other failure is a provider error. */
  async exists(ref: string, signal?: AbortSignal): Promise<boolean> {
    try {
      await this.#files.retrieveMetadata(ref, null, signal ? { signal } : undefined);
      return true;
    } catch (err) {
      if (err instanceof NotFoundError) return false;
      throw new BrainError("Checking a stored document failed", "provider", { cause: err });
    }
  }

  async remove(ref: string): Promise<void> {
    try {
      await this.#files.delete(ref);
    } catch (err) {
      throw new BrainError("Removing a stored document failed", "provider", { cause: err });
    }
  }
}

/** A client without streaming (a test's fake): free text fails as a provider error, never silently. */
function missingStream(): never {
  throw new BrainError("This client can't stream", "config");
}

/**
 * The evals preflight's credential check, unbilled: `models.list` (GET /v1/models) and `models.retrieve`
 * (GET /v1/models/{id}) read model metadata and generate nothing. It checks the key is accepted and that every
 * Anthropic model the fixed roles use is available to it. The answer names no key and no model id.
 */
export async function checkAnthropicAccess(
  opts: { env?: Record<string, string | undefined>; client?: Pick<Anthropic, "models"> } = {},
): Promise<AccessCheck> {
  const env = opts.env ?? process.env;
  if (!opts.client && !env.ANTHROPIC_API_KEY?.trim()) return { ok: false, detail: "the API key is not set" };
  const c = opts.client ?? createAnthropicClient();
  const list = c.models.list.bind(c.models);
  const retrieve = c.models.retrieve.bind(c.models);
  try {
    await list({ limit: 1 });
  } catch (err) {
    return { ok: false, detail: `the key was not accepted (${statusText(err)})` };
  }
  const models = [...new Set(Object.values(FIXED_ROLES).filter((b) => b.provider === "anthropic").map((b) => b.model))];
  let missing = 0;
  for (const m of models) {
    try {
      await retrieve(m);
    } catch {
      missing += 1;
    }
  }
  if (missing > 0) {
    return { ok: false, detail: `the key is accepted, but ${missing} of ${models.length} configured models are not available to it` };
  }
  return { ok: true, detail: `the key is accepted; ${models.length} of ${models.length} configured models are available` };
}
