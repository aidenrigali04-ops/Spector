import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { PROVIDER_MODELS } from "../profiles";
import {
  BrainError,
  NO_TOKENS,
  addTokens,
  type Attempt,
  type RunUsage,
  type StructuredModel,
  type StructuredRequest,
  type StructuredResult,
  type TokenCounts,
} from "./types";

/** Models that accept server-side refusal fallbacks. Haiku 5.5 has none. */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([PROVIDER_MODELS.opus, PROVIDER_MODELS.sonnet]);

/**
 * Refusal categories Anthropic bills when the refusal arrives before any output (as of September
 * 2026; see "How refusals are billed" in Anthropic's docs). A refusal that produced output is
 * always billed.
 */
const BILLED_PRE_OUTPUT_REFUSALS: ReadonlySet<string> = new Set(["bio", "frontier_llm", "reasoning_extraction"]);

type ParseFn = Anthropic["beta"]["messages"]["parse"];
type RawUsage = Anthropic.Beta.Messages.BetaUsage;
type RawStopDetails = Anthropic.Beta.Messages.BetaRefusalStopDetails | null;

interface RawIteration {
  type: string;
  model?: string | null;
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  cache_creation: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
}

function countsOf(u: {
  input_tokens: number | null;
  output_tokens: number;
  cache_read_input_tokens: number | null;
  cache_creation_input_tokens: number | null;
  cache_creation: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
}): TokenCounts {
  const written = u.cache_creation_input_tokens ?? 0;
  const oneHour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    inputTokens: u.input_tokens ?? 0,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    // Without the breakdown, writes are on the default 5-minute cache.
    cacheWrite5mTokens: u.cache_creation ? u.cache_creation.ephemeral_5m_input_tokens : written - oneHour,
    cacheWrite1hTokens: oneHour,
  };
}

/**
 * Normalizes the API's usage. `usage.iterations` is the per-attempt record of what is billed; the
 * top-level counts describe only the attempt that produced the returned message, so a run with a
 * fallback is totaled from its iterations. Exported for tests.
 */
export function usageFromAnthropic(
  raw: RawUsage,
  context: { requestedModel: string; servedModel: string; stopReason: string | null; stopDetails: RawStopDetails },
): RunUsage {
  const iterations = (raw.iterations ?? []) as RawIteration[];
  const lastIndex = iterations.length - 1;

  const attempts: Attempt[] =
    iterations.length === 0
      ? [{ model: context.servedModel, ...countsOf(raw), billed: null }]
      : iterations.map((it) => ({
          model: it.model ?? (it.type === "fallback_message" ? context.servedModel : context.requestedModel),
          ...countsOf(it),
          billed: null,
        }));

  for (const [i, attempt] of attempts.entries()) {
    const isLast = iterations.length === 0 || i === lastIndex;
    if (attempt.outputTokens > 0) attempt.billed = true;
    else if (isLast && context.stopReason === "refusal")
      attempt.billed = BILLED_PRE_OUTPUT_REFUSALS.has(context.stopDetails?.category ?? "");
    else if (isLast) attempt.billed = true;
    // An earlier attempt with no output declined before answering; its category is not reported.
    else attempt.billed = null;
  }

  const totals = attempts.reduce<TokenCounts>((sum, a) => addTokens(sum, a), NO_TOKENS);
  return { ...totals, thinkingTokens: raw.output_tokens_details?.thinking_tokens ?? 0, attempts };
}

/**
 * Claude, called directly through the Anthropic SDK (PLAN.md §2): structured outputs, adaptive
 * thinking with explicit effort, prompt caching on the stable system prefix, and server-side
 * refusal fallbacks where the model supports them.
 */
export class AnthropicModel implements StructuredModel {
  readonly #parse: ParseFn;

  /** Pass a client in tests; production reads credentials from the environment. */
  constructor(client: Pick<Anthropic, "beta"> = new Anthropic()) {
    this.#parse = client.beta.messages.parse.bind(client.beta.messages) as ParseFn;
  }

  async generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const { binding } = req;
    if (binding.provider !== "anthropic") throw new BrainError("Wrong provider for AnthropicModel", "config");

    const useFallbacks = FALLBACK_MODELS.has(binding.model);

    let response;
    try {
      response = await this.#parse(
        {
          model: binding.model,
          max_tokens: req.maxTokens ?? 16000,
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
      );
    } catch (err) {
      throw new BrainError("Model request failed", "provider", { cause: err });
    }

    const servedModel = response.model ?? binding.model;
    const usage = usageFromAnthropic(response.usage, {
      requestedModel: binding.model,
      servedModel,
      stopReason: response.stop_reason,
      stopDetails: response.stop_details ?? null,
    });
    const spent = { usage, servedModel };

    if (response.stop_reason === "refusal") throw new BrainError("Model declined the request", "refusal", spent);
    if (response.stop_reason === "max_tokens") throw new BrainError("Model output was truncated", "truncated", spent);
    if (response.parsed_output == null)
      throw new BrainError("Model output did not match the schema", "unparseable", spent);

    return {
      data: response.parsed_output as T,
      usage,
      servedModel,
      servedByFallback: (response.usage.iterations ?? []).some((i) => i.type === "fallback_message"),
    };
  }
}
