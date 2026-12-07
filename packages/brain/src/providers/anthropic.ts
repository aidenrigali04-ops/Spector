import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { FIXED_ROLES, PROVIDER_MODELS } from "../profiles";
import { estimateInputTokens, FALLBACK_HOPS, meteredCall, type AttemptUsage } from "../spend/meter";
import type { SpendLedger } from "../spend/ledger";
import { BrainError, statusText, type AccessCheck, type StructuredModel, type StructuredRequest, type StructuredResult } from "./types";

/** Models that accept server-side refusal fallbacks. Haiku 5.5 has none. */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([PROVIDER_MODELS.opus, PROVIDER_MODELS.sonnet]);

type ParseFn = Anthropic["beta"]["messages"]["parse"];

/**
 * The production client. `maxRetries: 0`: the SDK would otherwise retry timeouts, 408, 409, 429 and 5xx inside
 * one metered call, and a retried request can be billed more than once. Retries belong to callers, where each
 * attempt is its own metered call. Credentials come from the environment.
 */
export function createAnthropicClient(opts: { apiKey?: string } = {}): Anthropic {
  return new Anthropic({ ...opts, maxRetries: 0 });
}
type ParsedResponse = Awaited<ReturnType<ParseFn>>;

/** Billed usage: each attempt when the response lists them (a server-side fallback), else the totals. */
function anthropicUsage(response: ParsedResponse): AttemptUsage[] {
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
export class AnthropicModel implements StructuredModel {
  readonly #parse: ParseFn;
  readonly #spend: SpendLedger | undefined;

  /**
   * Pass a client in tests; production reads credentials from the environment. Every request goes through
   * the spend ledger (`spend`, else the process ledger from SPECTOR_SPEND_CAP_USD): there is no way around it.
   */
  constructor(client: Pick<Anthropic, "beta"> = createAnthropicClient(), spend?: SpendLedger) {
    this.#parse = client.beta.messages.parse.bind(client.beta.messages) as ParseFn;
    this.#spend = spend;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const { binding } = req;
    if (binding.provider !== "anthropic") throw new BrainError("Wrong provider for AnthropicModel", "config");

    const useFallbacks = FALLBACK_MODELS.has(binding.model);

    const maxTokens = req.maxTokens ?? 16000;
    let response;
    try {
      response = await meteredCall(
        this.#spend,
        {
          model: binding.model,
          estimate: {
            inputTokens: estimateInputTokens(req),
            outputTokens: maxTokens,
            cacheWrite: req.system.some((l) => l.cache),
            fallbackAttempts: useFallbacks ? FALLBACK_HOPS : 0,
          },
          ...(req.signal ? { signal: req.signal } : {}),
        },
        () =>
          this.#parse(
            {
              model: binding.model,
              max_tokens: maxTokens,
              system: req.system.map((layer) => ({
                type: "text" as const,
                text: layer.text,
                ...(layer.cache ? { cache_control: { type: "ephemeral" as const } } : {}),
              })),
              messages: [{ role: "user", content: req.user }],
              thinking: { type: "adaptive" },
              output_config: { effort: binding.effort, format: betaZodOutputFormat(req.schema) },
              ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
            },
            { signal: req.signal },
          ),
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
      usage: {
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
      },
      servedByFallback,
    };
  }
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
