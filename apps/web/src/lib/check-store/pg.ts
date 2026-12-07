import "server-only";
import {
  addCheckRun,
  deleteCheckRun,
  getCheckRun,
  listCheckRuns,
  listCheckRunsEndedBefore,
  listCheckRunsRunningBefore,
  settleCheckRun,
  type Actor,
  type CheckRunRow,
  type SpectorDb,
} from "@spector/db";
import { listLimit, parseCheckRecord, type CheckRecord } from "@/lib/check-record";
import type { CheckStore } from "./index";
import { assertReownable } from "./owner";

/** A firm row as a CheckRecord (with `ownerId`, server-side only, and `matter`), or null when it isn't one. */
function toRecord(row: CheckRunRow): CheckRecord | null {
  const record = parseCheckRecord(row);
  return record ? { ...record, ownerId: row.ownerId } : null;
}

const records = (rows: CheckRunRow[]) => rows.map(toRecord).filter((r): r is CheckRecord => r !== null);

/**
 * The check store in the firm database (F6): `verification_runs` rows, read and written as `actor` with
 * row-level security, so `get` and `list` return only what `can_read_run` allows (a filed check with its
 * matter, an unfiled one to its author) and the `viewer` argument is not needed. `delete` and `settle` reach
 * only rows the member may change. `"server"` reads and writes any owner's and is for the retention purge
 * only; it never adds a check.
 *
 * Visitors' checks never live here (they stay in the browser-owned local store), so `reown` moves nothing.
 */
export function pgCheckStore(db: SpectorDb, actor: Actor | "server"): CheckStore {
  return {
    async add(c) {
      if (actor === "server") throw new Error("The server doesn't run checks.");
      await addCheckRun(db, actor, { runRef: c.id, documentName: c.documentName, pasted: c.pasted, mode: c.mode, startedAt: c.startedAt });
    },
    async get(id) {
      const row = await getCheckRun(db, actor, id);
      return row ? toRecord(row) : null;
    },
    async list(opts) {
      return records(await listCheckRuns(db, actor, listLimit(opts?.limit)));
    },
    async settle(id, s) {
      return settleCheckRun(db, actor, id, s);
    },
    async reown(from, to) {
      assertReownable(from, to);
      return 0;
    },
    async delete(id) {
      return deleteCheckRun(db, actor, id);
    },
    async listFinishedBefore(iso) {
      return listCheckRunsEndedBefore(db, actor, iso);
    },
    async listRunningBefore(iso) {
      return listCheckRunsRunningBefore(db, actor, iso);
    },
  };
}
