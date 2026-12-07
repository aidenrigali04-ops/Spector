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

export interface StructuredResult<T> {
  data: T;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
  /** True when a server-side fallback model served the request after a refusal. */
  servedByFallback: boolean;
}

/** One interface for every provider so roles are provider-agnostic and tests can mock them. */
export interface StructuredModel {
  generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
}

export class BrainError extends Error {
  constructor(
    message: string,
    readonly code: "refusal" | "truncated" | "unparseable" | "config" | "provider" | "spend_cap",
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "BrainError";
  }
}

/** User-facing error text: never includes provider names, model ids, or raw provider messages. */
export function publicErrorMessage(err: unknown): string {
  if (err instanceof BrainError) {
    switch (err.code) {
      case "refusal":
        return "Spector couldn't complete this request. Try rephrasing it.";
      case "truncated":
        return "The answer was too long to finish. Try narrowing the question.";
      case "config":
        return "Spector is not fully configured yet.";
      case "spend_cap":
        return "This run stopped because Spector reached its spending limit. Nothing more was checked.";
      default:
        return "Spector hit a problem generating this answer. Please try again.";
    }
  }
  return "Something went wrong. Please try again.";
}
