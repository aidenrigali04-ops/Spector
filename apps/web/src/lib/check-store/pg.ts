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
 * matter, an unfiled one to its author) and the `viewer` argument is not needed. `delete` reaches only rows
 * the member ran; `settle` also settles a check they can read (see below). `"server"` reads and writes any owner's and is for the retention purge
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
      if (await settleCheckRun(db, actor, id, s)) return true;
      // Only the author may write a check's row. A teammate who can read it (a filed check) still settles it,
      // through the server path, so it never reads "Checking" for them after it ended. Safe: the settlement
      // comes from the workflow run (`reconcile`, the claim), and the WHERE clause never replaces a real
      // result. A member who can't read it gets false, exactly as for a missing id.
      if (actor === "server" || !(await getCheckRun(db, actor, id))) return false;
      return settleCheckRun(db, "server", id, s);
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
