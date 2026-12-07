import "server-only";
import { listMatterChecks, type Actor, type SpectorDb } from "@spector/db";
import { parseCheckRecord, type CheckRecord } from "./check-record";

/**
 * The checks filed to a matter, newest first, as the browser may see them (no `ownerId`), each with its
 * `matter`. Empty when the member can't read the matter: a walled matter reads like one with no checks. For
 * the matter page's "Checks" section (F6), which lists them with History's row.
 */
export async function matterChecks(db: SpectorDb, member: Actor, matterId: string): Promise<CheckRecord[]> {
  return (await listMatterChecks(db, member, matterId)).map((row) => parseCheckRecord(row)).filter((r): r is CheckRecord => r !== null);
}
