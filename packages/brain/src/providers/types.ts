import type { z } from "zod";
import type { ModelBinding } from "../profiles";
import type { SystemLayer } from "../prompt";
import type { CallContext } from "../worklog/purposes";

export interface StructuredRequest<T> {
  binding: ModelBinding;
  system: SystemLayer[];
  /** Volatile content: evidence ledger, the question, claims to audit. */
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Who asked and why, for the AI work log. Ids and a purpose only; never sent to a model. */
  context?: CallContext;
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

/** A free-text request: no schema, the answer streamed as it is written. */
export interface TextRequest {
  binding: ModelBinding;
  system: SystemLayer[];
  user: string;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Who asked and why, for the AI work log. Ids and a purpose only; never sent to a model. */
  context?: CallContext;
  /** Called with each piece of text as it arrives. */
  onText?: (delta: string) => void;
  /** Called when the text so far is void and the answer starts again (a refusal handed to a fallback model). */
  onRestart?: () => void;
}

export interface TextResult {
  /** The whole answer: the final text, never the pieces of an answer that was started again. */
  text: string;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
  servedByFallback: boolean;
}

/** Free-text generation, beside `StructuredModel`. A refusal, a cut-off answer and a failure throw `BrainError`. */
export interface TextModel {
  generateText(req: TextRequest): Promise<TextResult>;
}

/** A model that can do both: what a chat runs on. */
export type ChatModel = StructuredModel & TextModel;

export class BrainError extends Error {
  constructor(
    message: string,
    readonly code: "refusal" | "truncated" | "unparseable" | "config" | "provider" | "spend_cap" | "stopped",
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "BrainError";
  }
}

/**
 * The owner stopped the check. Thrown before a stage starts new work (a citation's checks, a model call);
 * a stage that meets it starts nothing more, so it is never an "uncertain" check or a failed run. A BrainError,
 * so no check swallows it.
 */
export class RunStoppedError extends BrainError {
  constructor() {
    super("This check was stopped.", "stopped");
    this.name = "RunStoppedError";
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
      case "stopped":
        return "This check was stopped.";
      case "spend_cap":
        return "This run stopped because Spector reached its spending limit. Nothing more was checked.";
      default:
        return "Spector hit a problem generating this answer. Please try again.";
    }
  }
  return "Something went wrong. Please try again.";
}

/** A preflight check's answer. `detail` never holds a key, a token or a model id. */
export interface AccessCheck {
  ok: boolean;
  detail: string;
}

/** An error's HTTP status for a preflight line, never its message (which could echo request details). */
export function statusText(err: unknown): string {
  const status = typeof err === "object" && err !== null ? (err as { status?: unknown }).status : undefined;
  return typeof status === "number" ? `HTTP ${status}` : "no answer";
}
