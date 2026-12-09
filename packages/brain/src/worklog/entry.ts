import type { ModelPrice } from "../profiles";
import type { BrainError } from "../providers/types";
import type { WorkPurpose } from "./purposes";

/** The spend ledger's name for a model's tier ("top", "mid", "small", "auditor"): never a provider or model id. */
export type WorkTier = ModelPrice["ledgerKey"];

/**
 * How a call ended: `ok`, its BrainError code, `error` for anything else, or `discarded`: started before it was known
 * to be wanted (`CallContext.heldFor`), and not used.
 */
export type WorkOutcome = "ok" | BrainError["code"] | "error" | "discarded";

/**
 * One model call, for the AI work log: who asked, why, on which matter, when, how it ended and what it cost.
 * Never the prompt, the answer, document text, a provider name or a model id.
 */
export interface WorkLogEntry {
  /** When the call started (ISO). */
  at: string;
  purpose: WorkPurpose;
  firmId: string | null;
  memberId: string | null;
  matterId: string | null;
  runId: string | null;
  conversationId: string | null;
  /** Null only for a model with no listed price (it can't run live). */
  tier: WorkTier | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Input written to the prompt cache (billed at 1.25x): with `cacheReadTokens`, how well the cache works. */
  cacheWriteTokens: number;
  /** US dollars: what the spend ledger settled for this call; 0 when no live call was made. */
  costUsd: number;
  durationMs: number;
  /** Milliseconds from the call's start to its first streamed text: what a reader waits. Null when nothing streamed. */
  firstTokenMs: number | null;
  servedByFallback: boolean;
  outcome: WorkOutcome;
}

/** Where entries go. May be slow or fail: the logged model never waits on it or lets it change a call. */
export interface WorkLogSink {
  record(entry: WorkLogEntry): void | Promise<void>;
}

/** Keeps entries in memory, for tests. */
export class MemoryWorkLogSink implements WorkLogSink {
  readonly entries: WorkLogEntry[] = [];
  record(entry: WorkLogEntry): void {
    this.entries.push(entry);
  }
}
