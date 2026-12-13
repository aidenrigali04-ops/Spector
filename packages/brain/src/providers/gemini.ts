import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { GEMINI_AUDITOR } from "../profiles";
import type { SpendLedger } from "../spend/ledger";
import { estimateInputTokens, meteredCall, meteredFetch } from "../spend/meter";
import { BrainError, statusText, userText, type AccessCheck, type StructuredModel, type StructuredRequest, type StructuredResult } from "./types";

type GenerateContent = GoogleGenAI["models"]["generateContent"];

/**
 * The production client. `@google/genai` 3.7.0 retries only when `httpOptions.retryOptions` is given (its
 * apiCall makes one attempt otherwise), so none is given. Its automatic continuation is turned off per request
 * (`config.automaticContinuation: false`, honored for calls without tools). One metered call is one request.
 * It sends with `meteredFetch`, so a failure before a request leaves is known to be unbilled.
 */
export function createGeminiClient(opts: { apiKey?: string } = {}): GoogleGenAI {
  return new GoogleGenAI({ apiKey: opts.apiKey ?? process.env.GEMINI_API_KEY, httpOptions: { fetch: meteredFetch } });
}

/**
 * The SDK does not say whether thinking counts inside maxOutputTokens, so the reservation adds a thinking
 * allowance of the same size on top.
 */
const THINKING_ALLOWANCE_FACTOR = 1;

/**
 * The second-family auditor (PLAN.md §3.3). Gemini model ids change often, so the id comes from
 * GEMINI_AUDITOR_MODEL rather than code. Bindings may reference it as "env:GEMINI_AUDITOR_MODEL".
 */
export class GeminiModel implements StructuredModel {
  readonly #generate: GenerateContent;
  readonly #spend: SpendLedger | undefined;
  /** The production client (`createGeminiClient`) tells the meter whether a request left; a test's doesn't. */
  readonly #sendTracked: boolean;

  /** Every request goes through the spend ledger (`spend`, else the process ledger), as in AnthropicModel. */
  constructor(client?: Pick<GoogleGenAI, "models">, spend?: SpendLedger) {
    const c = client ?? createGeminiClient();
    this.#sendTracked = client === undefined;
    this.#generate = c.models.generateContent.bind(c.models);
    this.#spend = spend;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    if (req.binding.provider !== "google") throw new BrainError("Wrong provider for GeminiModel", "config");
    const model = resolveModelId(req.binding.model);
    // Text only: a document held by another provider can't be read here. Cache marks don't apply.
    if (typeof req.user !== "string" && req.user.some((b) => b.type === "file" || b.type === "image")) {
      throw new BrainError("This provider can't read a stored document", "config");
    }

    const maxTokens = req.maxTokens ?? 16000;
    let response;
    try {
      response = await meteredCall(
        this.#spend,
        {
          model: req.binding.model,
          resolvedModel: model,
          estimate: {
            inputTokens: estimateInputTokens(req),
            outputTokens: maxTokens * (1 + THINKING_ALLOWANCE_FACTOR),
            cacheWrite: false,
            fallbackAttempts: 0,
          },
          ...(req.signal ? { signal: req.signal } : {}),
          sendTracked: this.#sendTracked,
        },
        () =>
          this.#generate({
            model,
            contents: userText(req.user),
            config: {
              systemInstruction: req.system.map((l) => l.text).join("\n\n"),
              responseMimeType: "application/json",
              responseJsonSchema: z.toJSONSchema(req.schema),
              maxOutputTokens: maxTokens,
              // The SDK otherwise re-sends the request while the answer carries a continuation token (one billed
              // request per hop, unbounded). One metered call must be exactly one billed request.
              automaticContinuation: false,
              abortSignal: req.signal,
            },
          }),
        (r) => {
          const u = r.usageMetadata;
          const cached = u?.cachedContentTokenCount ?? 0;
          return [
            {
              // promptTokenCount includes the cached tokens; thinking is billed as output.
              inputTokens: Math.max(0, (u?.promptTokenCount ?? 0) - cached) + (u?.toolUsePromptTokenCount ?? 0),
              outputTokens: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
              cacheReadTokens: cached,
              cacheWriteTokens: 0,
            },
          ];
        },
      );
    } catch (err) {
      if (err instanceof BrainError) throw err;
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    const text = response.text;
    if (!text) throw new BrainError("Model returned no content", "refusal");

    let data: T;
    try {
      data = req.schema.parse(JSON.parse(text));
    } catch (err) {
      throw new BrainError("Model output did not match the schema", "unparseable", { cause: err });
    }

    const usage = response.usageMetadata;
    return {
      data,
      usage: {
        inputTokens: usage?.promptTokenCount ?? 0,
        outputTokens: usage?.candidatesTokenCount ?? 0,
        cacheReadTokens: usage?.cachedContentTokenCount ?? 0,
      },
      servedByFallback: false,
    };
  }
}

export function resolveModelId(model: string): string {
  if (!model.startsWith("env:")) return model;
  const name = model.slice(4);
  const value = process.env[name];
  if (!value) throw new BrainError(`${name} is not set`, "config");
  return value;
}

/**
 * The evals preflight's credential check, unbilled: `models.list` and `models.get` read model metadata and
 * generate nothing. It checks the key is accepted and the auditor model (GEMINI_AUDITOR_MODEL) is available to
 * it. The answer names no key and no model id.
 */
export async function checkGeminiAccess(
  opts: { env?: Record<string, string | undefined>; client?: Pick<GoogleGenAI, "models"> } = {},
): Promise<AccessCheck> {
  const env = opts.env ?? process.env;
  const key = env.GEMINI_API_KEY?.trim();
  if (!opts.client && !key) return { ok: false, detail: "the API key is not set" };
  const ref = GEMINI_AUDITOR.model;
  const model = ref.startsWith("env:") ? env[ref.slice(4)]?.trim() : ref;
  if (!model) return { ok: false, detail: "the auditor model id is not set" };
  const c = opts.client ?? createGeminiClient(key ? { apiKey: key } : {});
  const list = c.models.list.bind(c.models);
  const get = c.models.get.bind(c.models);
  try {
    await list({ config: { pageSize: 1 } });
  } catch (err) {
    return { ok: false, detail: `the key was not accepted (${statusText(err)})` };
  }
  try {
    await get({ model });
  } catch (err) {
    return { ok: false, detail: `the key is accepted, but the auditor model is not available to it (${statusText(err)})` };
  }
  return { ok: true, detail: "the key is accepted; the auditor model is available" };
}
