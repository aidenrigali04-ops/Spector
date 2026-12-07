import type { z } from "zod";
import type { ModelBinding } from "../profiles";
import type { SystemLayer } from "../prompt";

export interface StructuredRequest<T> {
  binding: ModelBinding;
  system: SystemLayer[];
  /** Volatile content: evidence ledger, the question, claims to audit. */
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface TokenCounts {
  /** Input that was neither read from nor written to the prompt cache. */
  inputTokens: number;
  /** Everything the model generated, thinking included. */
  outputTokens: number;
  cacheReadTokens: number;
  cacheWrite5mTokens: number;
  cacheWrite1hTokens: number;
}

/** One model's attempt at a request. There is more than one when a refusal fallback took over. */
export interface Attempt extends TokenCounts {
  model: string;
  /**
   * Whether the provider bills this attempt. False for a refusal before any output in a category the
   * provider doesn't bill; null when the response can't say (a decline before any output, followed by
   * a fallback, leaves no category behind).
   */
  billed: boolean | null;
}

/** Usage across every attempt, plus how much of the output was thinking. */
export interface RunUsage extends TokenCounts {
  thinkingTokens: number;
  attempts: Attempt[];
}

export interface StructuredResult<T> {
  data: T;
  usage: RunUsage;
  /** The model that produced the answer; differs from the requested one when a fallback served it. */
  servedModel: string;
  /** True when a server-side fallback model served the request after a refusal. */
  servedByFallback: boolean;
}

/** One interface for every provider so roles are provider-agnostic and tests can mock them. */
export interface StructuredModel {
  generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
}

export class BrainError extends Error {
  /** What the failed request still used, when the provider reported it (a refusal, a cut-off answer). */
  readonly usage?: RunUsage;
  readonly servedModel?: string;

  constructor(
    message: string,
    readonly code: "refusal" | "truncated" | "unparseable" | "config" | "provider",
    options?: { cause?: unknown; usage?: RunUsage; servedModel?: string },
  ) {
    super(message, options);
    this.name = "BrainError";
    this.usage = options?.usage;
    this.servedModel = options?.servedModel;
  }
}

/** Sums token counts. */
export function addTokens(a: TokenCounts, b: TokenCounts): TokenCounts {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWrite5mTokens: a.cacheWrite5mTokens + b.cacheWrite5mTokens,
    cacheWrite1hTokens: a.cacheWrite1hTokens + b.cacheWrite1hTokens,
  };
}

export const NO_TOKENS: TokenCounts = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
};

/** Usage for a single attempt by one model, for providers without per-attempt reporting. */
export function singleAttemptUsage(model: string, counts: TokenCounts, thinkingTokens = 0): RunUsage {
  return { ...counts, thinkingTokens, attempts: [{ model, ...counts, billed: true }] };
}

/** User-facing error text: never includes provider names, model ids, or raw provider messages. */
export function publicErrorMessage(err: unknown): string {
  if (err instanceof BrainError) {
    switch (err.code) {
      case "refusal":
        return "Specter couldn't complete this request. Try rephrasing it.";
      case "truncated":
        return "The answer was too long to finish. Try narrowing the question.";
      case "config":
        return "Specter is not fully configured yet.";
      default:
        return "Specter hit a problem generating this answer. Please try again.";
    }
  }
  return "Something went wrong. Please try again.";
}
