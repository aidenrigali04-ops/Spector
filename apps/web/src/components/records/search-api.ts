import type { FoundInRecord, RecordSearch } from "@spector/db";

/**
 * Why there's no answer. `not_yet`: the search isn't on this server's database yet, for the few minutes after an
 * update. `too_long`: it was stopped, so that others get their answers. `gone`: the record was removed, or can't be
 * opened any more.
 */
export type NoAnswer = "not_yet" | "too_long" | "gone" | "error";

export const NO_ANSWER: Record<NoAnswer, string> = {
  not_yet: "Searching records isn't ready yet. Try again in a few minutes.",
  too_long: "That took too long. Try fewer words, or longer ones.",
  gone: "This record was removed, or you no longer have access to it.",
  error: "The search didn't finish. Check your connection and try again.",
};

const WHY: Partial<Record<number, NoAnswer>> = { 404: "gone", 503: "not_yet", 504: "too_long" };

/** Asks a records route. Null when the asking was called off. */
async function ask<T extends object>(route: "search" | "find", body: object, signal: AbortSignal): Promise<T | NoAnswer | null> {
  try {
    const res = await fetch(`/api/crm/records/${route}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (res.ok) return (await res.json()) as T;
    return WHY[res.status] ?? "error";
  } catch {
    return signal.aborted ? null : "error";
  }
}

/** The records whose pages say the words, or whose name does; on one matter, or on every matter the person can open. */
export const askRecords = (asked: { q: string; matter?: string; skip?: number; limit?: number }, signal: AbortSignal) => ask<RecordSearch>("search", asked, signal);

/** Where the words are in one record: every page that has them, and their places on `page`. */
export const askRecord = (asked: { record: string; q: string; page: number }, signal: AbortSignal) => ask<FoundInRecord>("find", asked, signal);
