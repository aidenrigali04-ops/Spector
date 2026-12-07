import "server-only";
import { listMatterChecks, type Actor, type SpectorDb } from "@spector/db";
import { parseCheckRecord, type CheckRecord } from "./check-record";

/**
 * The checks filed to a matter, newest first, as the browser may see them (no `ownerId`), each with its
 * `matter` and `mine` (the member ran it). Empty when the member can't read the matter: a walled matter reads like one with no checks. For
 * the matter page's "Checks" section (F6), which lists them with History's row.
 */
export async function matterChecks(db: SpectorDb, member: Actor, matterId: string): Promise<CheckRecord[]> {
  const records: CheckRecord[] = [];
  for (const row of await listMatterChecks(db, member, matterId)) {
    const record = parseCheckRecord(row);
    if (record) records.push({ ...record, mine: row.ownerId === member.userId });
  }
  return records;
}
