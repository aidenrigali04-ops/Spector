import "server-only";
import { findInRecord, searchRecords, type FoundInRecord, type RecordSearch } from "@spector/db";
import { firmContext } from "@/lib/firm";

/*
 * Finding records by what their pages say (Firm setup slice 5), as the signed-in member. The database leaves out what
 * is behind a wall before it looks at anything, so an answer here never hints at it.
 */

/** Why there's no answer, though nothing failed; and the status that says so. */
export const UNANSWERED = { not_yet: 503, too_long: 504 } as const;
type Unanswered = keyof typeof UNANSWERED;

/** The database hasn't got the search yet (the code can go live a few minutes before its migration), or stopped it. */
const WHY: Record<string, Unanswered | undefined> = { "42883": "not_yet", "57014": "too_long" };

async function answerOf<T>(asking: Promise<T>): Promise<T | Unanswered> {
  try {
    return await asking;
  } catch (err) {
    const why = WHY[String((err as { code?: unknown } | null)?.code)];
    if (why) return why;
    throw err;
  }
}

export async function findRecords(words: string, where: { matterId?: string; skip?: number; limit?: number }): Promise<RecordSearch | Unanswered> {
  const { db, member } = await firmContext();
  return answerOf(searchRecords(db, member, words, where));
}

/** Inside one record; null for one the member can't open. */
export async function findOnPages(recordId: string, words: string, page: number): Promise<FoundInRecord | Unanswered | null> {
  const { db, member } = await firmContext();
  return answerOf(findInRecord(db, member, recordId, words, page));
}
