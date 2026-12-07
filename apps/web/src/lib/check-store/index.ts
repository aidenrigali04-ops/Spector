import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckState, RunMode, StatusCounts } from "@spector/core";
import { importLocalCheckRuns, type Actor, type SpectorDb } from "@spector/db";
import { MAX_LIST_LIMIT, type CheckRecord } from "@/lib/check-record";
import { checkStoreAllowed } from "@/lib/checks-server";
import { localDbFromEnv } from "@/lib/local-db";
import { isVisitorOwnerId } from "./owner";
import { pgCheckStore } from "./pg";
import { sqliteCheckStore } from "./sqlite";

export type { CheckRecord } from "@/lib/check-record";
export { assertReownable, isVisitorOwnerId, VISITOR_OWNER_PREFIX, visitorOwnerId } from "./owner";

/** What a start records. Never the brief's text. */
export interface NewCheck {
  id: string;
  documentName: string;
  pasted: boolean;
  mode: RunMode;
  startedAt: string;
  /** Who ran it: the signed-in member, or a visitor (`visitor:<uuid>`); null with the firm database off. */
  ownerId: string | null;
}

/**
 * Who is reading, when the firm database is on (owner's ruling RF1): a member sees the checks they ran;
 * a check with no owner (older local history) belongs to the firm's owner account. No viewer: no filter.
 */
export interface CheckViewer {
  /** The reader's owner id: a member's user id, or a visitor's `visitor:<uuid>` (who never sees ownerless). */
  memberId: string;
  /** True for the firm's owner account. */
  seesOwnerless: boolean;
}

/** Whether `viewer` may see `record`. Without a viewer (firm database off), everything is visible. */
export function visibleTo(record: Pick<CheckRecord, "ownerId">, viewer: CheckViewer | undefined): boolean {
  if (!viewer) return true;
  const owner = record.ownerId ?? null;
  return owner === null ? viewer.seesOwnerless : owner === viewer.memberId;
}

/**
 * How a check ended. A `gone` settlement (the run can't be found in the world) is "not_finished" with no
 * finish time, and is the one settlement a real result may later replace.
 */
export interface Settlement {
  state: Exclude<CheckState, "running">;
  /** Null only for a `gone` settlement. */
  finishedAt: string | null;
  counts: StatusCounts;
  summary: string;
  gone?: boolean;
}

/** A record settled as gone: not finished, with no finish time. */
export const isGoneRecord = (r: Pick<CheckRecord, "state" | "finishedAt">): boolean =>
  r.state === "not_finished" && r.finishedAt === null;

/** Whether `s` may be written over `current`: a running record, or a gone one replaced by a real result. */
export const maySettle = (current: Pick<CheckRecord, "state" | "finishedAt">, s: Settlement): boolean =>
  current.state === "running" || (isGoneRecord(current) && !s.gone);

/**
 * The index of checks history reads: one row per check. A run's events stay in the Workflow world; this
 * holds only what a list needs. Phase B swaps it for `verification_runs` behind the same interface.
 */
export interface CheckStore {
  add(c: NewCheck): Promise<void>;
  /** Null when there is none, or `viewer` may not see it: the two are indistinguishable. */
  get(id: string, viewer?: CheckViewer): Promise<CheckRecord | null>;
  /** Newest first; `limit` defaults to 50, at most 200; only what `viewer` may see. */
  list(opts?: { limit?: number; viewer?: CheckViewer }): Promise<CheckRecord[]>;
  /**
   * Records how a check ended. Ignored once the record is settled, except that a real result replaces a
   * `gone` settlement (once: a real result is never replaced). True when the record changed.
   */
  settle(id: string, s: Settlement): Promise<boolean>;
  /**
   * Moves every check visitor `from` ran to `to` (a sign-in claims the visitor's checks), in one statement.
   * Throws unless `from` is a visitor's owner id, so a member's or an ownerless check is never claimed.
   * Answers how many moved.
   */
  reown(from: string, to: string): Promise<number>;
  /**
   * Removes one check's index row. Not viewer-scoped: the caller has already checked who may delete it.
   * True when a row was removed.
   */
  delete(id: string): Promise<boolean>;
  /**
   * The ids of every check that has ended (finished, stopped or not finished, never a running one) and
   * ended before `iso` (a gone check, with no finish time, by its start). Server-wide: any owner's.
   */
  listFinishedBefore(iso: string): Promise<string[]>;
  /**
   * The ids of every check still marked running that started before `iso`: most are checks nobody opened
   * again after they ended, which only a read of their run settles. Server-wide: any owner's.
   */
  listRunningBefore(iso: string): Promise<string[]>;
}

type Env = Record<string, string | undefined>;
const stores = new Map<string, CheckStore>();

/**
 * The local check store: `<SPECTOR_DATA_DIR or cwd/.spector-data>/checks.db`, one per file. Null in a
 * production deployment and on Vercel (no durable local disk there), which hides every history surface.
 */
export function checkStoreFromEnv(env: Env, cwd: string = process.cwd()): CheckStore | null {
  if (!checkStoreAllowed(env)) return null;
  const dir = env.SPECTOR_DATA_DIR?.trim() || join(cwd, ".spector-data");
  const file = join(dir, "checks.db");
  let store = stores.get(file);
  if (!store) {
    store = sqliteCheckStore(file);
    stores.set(file, store);
  }
  return store;
}

/**
 * The store for whoever is asking (F6, with the owner's 2026-12-06 decision that checks are free):
 * - a signed-in member, with the local firm database on: the firm database (`pgCheckStore`), behind
 *   `can_read_run`. The first time, the old local history is imported into the firm (`importLocalChecks`);
 * - anyone else (a visitor, or the firm database off): `checkStoreFromEnv(env)`, exactly as before.
 * Null where there is no store (a production deployment, Vercel). Throws when the firm database can't open.
 */
export async function checkStoreFor(env: Env, member: Actor | null, cwd: string = process.cwd()): Promise<CheckStore | null> {
  if (member) {
    const db = await localDbFromEnv(env, cwd);
    if (db) {
      await importLocalChecks(env, db, member.firmId, cwd);
      return pgCheckStore(db, member);
    }
  }
  return checkStoreFromEnv(env, cwd);
}

const serverStores = new WeakMap<SpectorDb, CheckStore>();

/** The firm database's store as the server (any owner's checks), for the retention purge only. Null when it is off. */
export async function serverCheckStore(env: Env, cwd: string = process.cwd()): Promise<CheckStore | null> {
  const db = await localDbFromEnv(env, cwd);
  if (!db) return null;
  let store = serverStores.get(db);
  if (!store) {
    store = pgCheckStore(db, "server");
    serverStores.set(db, store);
  }
  return store;
}

const ZERO: StatusCounts = { Verified: 0, "Needs review": 0, "Not found": 0, Mismatch: 0, Unchecked: 0, "Not finished": 0 };

/** How `r` ended, as a settlement; null while it is running. */
function settlementOf(r: CheckRecord): Settlement | null {
  if (r.state === "running") return null;
  const counts = r.counts ?? ZERO;
  const summary = r.summary ?? "";
  return isGoneRecord(r)
    ? { state: "not_finished", finishedAt: null, counts, summary, gone: true }
    : { state: r.state, finishedAt: r.finishedAt, counts, summary };
}

/**
 * Moves every check `visitor` ran from `from` (the local store) into `to` (the member's firm store): each is
 * added and settled as it stands, unfiled, confirmed readable in `to`, and only then removed from `from`. A
 * check already in `to` is kept as it is, so a retry after a failure never duplicates one; once removed from
 * `from` it can't be claimed again. Throws on any failure (what moved stays moved). Answers how many moved.
 */
export async function moveVisitorChecks(from: CheckStore, to: CheckStore, visitor: string): Promise<number> {
  if (!isVisitorOwnerId(visitor)) throw new Error("Only a visitor's checks can move to an account.");
  const viewer = { memberId: visitor, seesOwnerless: false };
  let moved = 0;
  for (;;) {
    const batch = await from.list({ limit: MAX_LIST_LIMIT, viewer });
    if (batch.length === 0) return moved;
    for (const r of batch) {
      await to.add({ id: r.id, documentName: r.documentName, pasted: r.pasted, mode: r.mode, startedAt: r.startedAt, ownerId: null });
      const s = settlementOf(r);
      if (s) await to.settle(r.id, s);
      if (!(await to.get(r.id))) throw new Error("A visitor's check couldn't be moved to the account.");
      await from.delete(r.id);
      moved += 1;
    }
  }
}

const IMPORT_NAME = "checks.db";
const imports = new WeakMap<SpectorDb, Promise<void>>();

/**
 * Once per firm database: up to 200 of the newest rows the old local history (`<data dir>/checks.db`) holds
 * for members or nobody (never a visitor's) go into the firm, unfiled, under the member who ran them, or the
 * firm's owner (Dana) when they have no owner; the import is recorded in `spector_local.imports` in the same
 * transaction, and the rows it took are then removed from the local file. A failure is logged and tried
 * again on the next read; it never fails a request.
 */
export function importLocalChecks(env: Env, db: SpectorDb, firmId: string, cwd: string = process.cwd()): Promise<void> {
  let done = imports.get(db);
  if (!done) {
    done = (async () => {
      const dir = env.SPECTOR_DATA_DIR?.trim() || join(cwd, ".spector-data");
      const local = existsSync(join(dir, "checks.db")) ? checkStoreFromEnv(env, cwd) : null;
      const rows = local ? (await local.list({ limit: MAX_LIST_LIMIT })).filter((r) => !(r.ownerId && isVisitorOwnerId(r.ownerId))) : [];
      const imported = await importLocalCheckRuns(
        db,
        firmId,
        IMPORT_NAME,
        rows.map((r) => ({
          runRef: r.id,
          documentName: r.documentName,
          pasted: r.pasted,
          mode: r.mode,
          startedAt: r.startedAt,
          state: r.state,
          finishedAt: r.finishedAt,
          counts: r.counts,
          summary: r.summary,
          ownerId: r.ownerId ?? null,
        })),
      );
      for (const id of imported) await local?.delete(id);
    })().catch((err: unknown) => {
      imports.delete(db);
      console.error("The local check history couldn't be imported; it will be tried again.", err);
    });
    imports.set(db, done);
  }
  return done;
}
