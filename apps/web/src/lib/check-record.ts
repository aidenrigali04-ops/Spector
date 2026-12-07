import { z } from "zod";
import { RunMode, STATUS_WORDS, type CheckState, type StatusCounts } from "@spector/core";

/**
 * One check as history lists it: what was checked, how, where it stands and what it found.
 * Never the brief's text: pasted text and files stay in the browser.
 */
export interface CheckRecord {
  id: string;
  documentName: string;
  pasted: boolean;
  mode: RunMode;
  state: CheckState;
  startedAt: string;
  finishedAt: string | null;
  counts: StatusCounts | null;
  summary: string | null;
  /**
   * Server-side only: the member who ran it (null for older local history, or with the firm database
   * off). `publicRecord` strips it from every API answer and page prop.
   */
  ownerId?: string | null;
  /**
   * The matter the check is filed to (firm database only): null or absent when it is unfiled. A member sees
   * a filed check only while they can read its matter, so the name is never one they couldn't see.
   */
  matter?: { id: string; name: string } | null;
  /**
   * Whether the person asking ran this check, computed on the server (`publicRecord`): only they may stop,
   * delete or file it. A visitor's own checks are mine; with the firm database off, every check is.
   */
  mine?: boolean;
}

/**
 * A record as the browser may see it: without `ownerId`, with `mine` for `viewer` (the reader's owner id and
 * whether they see ownerless checks, as `CheckViewer`). No viewer (the firm database off): every check is mine.
 */
export function publicRecord(record: CheckRecord, viewer: { memberId: string; seesOwnerless: boolean } | undefined): CheckRecord {
  const { ownerId, ...rest } = record;
  const owner = ownerId ?? null;
  const mine = !viewer ? true : owner === null ? viewer.seesOwnerless : owner === viewer.memberId;
  return { ...rest, mine };
}

const count = z.number().int().nonnegative();
const StatusCountsSchema = z.object({
  Verified: count,
  "Needs review": count,
  "Not found": count,
  Mismatch: count,
  Unchecked: count,
  "Not finished": count,
});

const CheckRecordSchema = z.object({
  id: z.string().min(1),
  documentName: z.string(),
  pasted: z.boolean(),
  mode: RunMode,
  state: z.enum(["running", "finished", "stopped", "not_finished"]),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  counts: StatusCountsSchema.nullable(),
  summary: z.string().nullable(),
  matter: z.object({ id: z.string().min(1), name: z.string() }).nullable().optional(),
  mine: z.boolean().optional(),
});

/** A CheckRecord from untrusted JSON (an API answer), or null when it isn't one. */
export function parseCheckRecord(raw: unknown): CheckRecord | null {
  const parsed = CheckRecordSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "14 citations: 2 not found, 1 mismatch, 11 verified": worst first (Not found, Mismatch, Needs review,
 * Unchecked, Not finished, Verified), zero parts left out, in the words `runSummary` uses. With no
 * citations, only a finished check says "No case citations found"; any other state gives "" (a stopped
 * or lost check may have ended before finding any).
 */
export function countsLine(counts: StatusCounts, state: CheckState): string {
  const total = [...STATUS_WORDS, "Not finished" as const].reduce((sum, word) => sum + counts[word], 0);
  if (total === 0) return state === "finished" ? "No case citations found" : "";
  const parts = [
    counts["Not found"] > 0 ? `${counts["Not found"]} not found` : null,
    counts.Mismatch > 0 ? plural(counts.Mismatch, "mismatch", "mismatches") : null,
    counts["Needs review"] > 0 ? `${counts["Needs review"]} ${counts["Needs review"] === 1 ? "needs" : "need"} review` : null,
    counts.Unchecked > 0 ? `${counts.Unchecked} unchecked` : null,
    counts["Not finished"] > 0 ? `${counts["Not finished"]} not finished` : null,
    counts.Verified > 0 ? `${counts.Verified} verified` : null,
  ].filter((p): p is string => p !== null);
  return `${plural(total, "citation", "citations")}: ${parts.join(", ")}`;
}

export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 200;

/** How many checks a list returns: 50 by default, between 1 and 200. */
export function listLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(limit)));
}
