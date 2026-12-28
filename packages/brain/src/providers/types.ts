import type { z } from "zod";
import type { ModelBinding } from "../profiles";
import type { SystemLayer } from "../prompt";
import type { CallContext } from "../worklog/purposes";

/**
 * One piece of a user turn. `cache` puts a cache breakpoint on the block: everything up to and including it (the
 * system prompt, then the turn's blocks so far) is a cacheable prefix (the 5-minute cache). A `file` block is a
 * document the provider already holds, sent by its reference (`ref`, server-side only: never shown, logged or
 * sent to the browser); `chars` is its length, for the spend estimate.
 */
export type UserBlock =
  | { type: "text"; text: string; cache?: boolean }
  | { type: "file"; ref: string; chars: number; cache?: boolean }
  /**
   * A page image sent inline (base64), e.g. a scanned page of a matter's record to transcribe. `chars` is its
   * equivalent length for the spend estimate (an over-estimate of its tokens at 2 characters a token).
   */
  | { type: "image"; mediaType: "image/png"; data: string; chars: number; cache?: boolean };

/** A user turn: one string, or blocks in order. */
export type UserContent = string | UserBlock[];

/** A user turn's text: a string as is; blocks' text joined with new lines, files left out. */
export function userText(user: UserContent): string {
  if (typeof user === "string") return user;
  return user.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
}

export interface StructuredRequest<T> {
  binding: ModelBinding;
  system: SystemLayer[];
  /** Volatile content: evidence ledger, the question, claims to audit. Blocks when part of it is a cacheable prefix. */
  user: UserContent;
  schema: z.ZodType<T>;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Who asked and why, for the AI work log. Ids and a purpose only; never sent to a model. */
  context?: CallContext;
  /**
   * Called with each piece of the answer's text as it arrives, when the provider streams it (an output budget
   * too large to wait for in one response). Never called for an answer that is not streamed. The work log
   * reads the first one as the time to first text.
   */
  onText?: (delta: string) => void;
  /**
   * Stream the answer even when its output budget is small enough to wait for, so `onText` gets its JSON as it is
   * written (a chat answer shown as it arrives). The result is the same parsed answer.
   */
  stream?: boolean;
  /** Called when a streamed answer starts again (a refusal handed to a fallback model): the text so far is void. */
  onRestart?: () => void;
}

/** A call's tokens. `cacheWriteTokens`: input written to the cache (absent where a model doesn't say). */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens?: number;
}

export interface StructuredResult<T> {
  data: T;
  usage: Usage;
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
  user: UserContent;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Who asked and why, for the AI work log. Ids and a purpose only; never sent to a model. */
  context?: CallContext;
  /** Called with each piece of text as it arrives. */
  onText?: (delta: string) => void;
  /** Called when the text so far is void and the answer starts again (a refusal handed to a fallback model). */
  onRestart?: () => void;
  /**
   * Lets the model search the web (the provider's own search tool, run on its servers), at most `maxUses` times.
   * What it finds is unverified: the caller checks it against a source of record before using it.
   */
  webSearch?: { maxUses: number };
}

export interface TextResult {
  /** The whole answer: the final text, never the pieces of an answer that was started again. */
  text: string;
  usage: Usage;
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
