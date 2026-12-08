import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CheckState, RunMode, StatusCounts } from "@spector/core";
import { checkRunExists, importLocalCheckRuns, SEED, type Actor, type SpectorDb } from "@spector/db";
import { MAX_LIST_LIMIT, type CheckRecord } from "@/lib/check-record";
import { checkStoreAllowed } from "@/lib/checks-server";
import { firmDbFromEnv } from "@/lib/db";
import { hostedDbAsked } from "@/lib/env";
import { isVisitorOwnerId } from "./owner";
import { pgCheckStore } from "./pg";
import { sqliteCheckStore } from "./sqlite";
import { errorSummary } from "../error-summary";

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
 * - a signed-in member, with a firm database on (`firmDbFromEnv`: the hosted one when SPECTOR_DATABASE_URL is
 *   set, else the local one): the firm database (`pgCheckStore`), behind `can_read_run`. With the local one, the
 *   first time, the old local history is imported into the firm (`importLocalChecks`);
 * - anyone else (a visitor, or the firm database off): `checkStoreFromEnv(env)`, exactly as before.
 * Null where there is no store for them (a visitor, or anyone with the firm database off, in a production
 * deployment or on Vercel). Throws when the firm database can't open.
 */
export async function checkStoreFor(env: Env, member: Actor | null, cwd: string = process.cwd()): Promise<CheckStore | null> {
  if (member) {
    const db = await firmDbFromEnv(env, cwd);
    if (db) {
      // The local history belongs to the one local firm (the seed's): never imported into a hosted firm, and a
      // member of any other firm never takes it.
      if (!hostedDbAsked(env) && member.firmId === SEED.firmId) await importLocalChecks(env, db, member.firmId, cwd);
      return pgCheckStore(db, member);
    }
  }
  return checkStoreFromEnv(env, cwd);
}

const serverStores = new WeakMap<SpectorDb, CheckStore>();

/** The firm database's store as the server (any owner's checks), for the retention purge only. Null when it is off. */
export async function serverCheckStore(env: Env, cwd: string = process.cwd()): Promise<CheckStore | null> {
  const db = await firmDbFromEnv(env, cwd);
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
 * Moves every check `visitor` ran from `from` (the local store) into `to` (the member's firm store), each in
 * its own step: if `to` already holds the run (anyone's: an earlier claim that stopped part way, perhaps by
 * another member on this browser), it is skipped and only its local index row is removed, so it never
 * changes hands; otherwise it is added and settled as it stands, unfiled, confirmed readable, and then its
 * local index row is removed (`delete` removes the row only, never the run's data, which the firm row now
 * owns). A failure on one check is counted and the others go on; the failed one stays for the next sign-in.
 */
export async function moveVisitorChecks(from: CheckStore, to: CheckStore, visitor: string): Promise<{ moved: number; failed: number }> {
  if (!isVisitorOwnerId(visitor)) throw new Error("Only a visitor's checks can move to an account.");
  const viewer = { memberId: visitor, seesOwnerless: false };
  const tried = new Set<string>();
  let moved = 0;
  let failed = 0;
  for (;;) {
    const batch = (await from.list({ limit: MAX_LIST_LIMIT, viewer })).filter((r) => !tried.has(r.id));
    if (batch.length === 0) return { moved, failed };
    for (const r of batch) {
      tried.add(r.id);
      try {
        const existing = await to.get(r.id);
        if (existing) {
          // An earlier claim added it but its result wasn't saved: save it now (a real result is never replaced).
          const s = settlementOf(r);
          if (s && (existing.state === "running" || isGoneRecord(existing))) await to.settle(r.id, s);
        } else {
          await to.add({ id: r.id, documentName: r.documentName, pasted: r.pasted, mode: r.mode, startedAt: r.startedAt, ownerId: null });
          // Nothing readable after the add: the firm already held this run under someone else. Skip it.
          if (await to.get(r.id)) {
            const s = settlementOf(r);
            if (s) await to.settle(r.id, s);
            moved += 1;
          }
        }
        await from.delete(r.id);
      } catch {
        failed += 1;
      }
    }
  }
}

/**
 * With the firm database on, whether a run id has a firm row (anyone's); undefined when it is off. Passed to
 * the local store's delete and purge so they never remove run data a firm row owns.
 */
export async function firmOwnsRun(env: Env, cwd: string = process.cwd()): Promise<((id: string) => Promise<boolean>) | undefined> {
  let db: SpectorDb | null;
  try {
    db = await firmDbFromEnv(env, cwd);
  } catch {
    // Can't tell: refuse. The local delete answers 503 and the purge keeps the row for its next pass, so a
    // run's data is never left on disk with no row pointing at it.
    return async () => {
      throw new Error("The firm database couldn't be opened, so this check's run data can't be vouched for.");
    };
  }
  return db ? (id) => checkRunExists(db, id) : undefined;
}

const IMPORT_NAME = "checks.db";
const imports = new WeakMap<SpectorDb, Promise<void>>();

/**
 * Once per firm database: up to 200 of the newest rows the old local history (`<data dir>/checks.db`) holds
 * for members or nobody (never a visitor's) go into the firm, unfiled, under the member who ran them, or the
 * firm's owner (Dana) when they have no owner; the import is recorded in `spector_local.imports` in the same
 * transaction, and the index rows it took are then removed from the local file (never run data). Only for
 * the seed's firm: the local history is the one local firm's. A failure is logged and tried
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
      // Only the local index rows go, never run data (the firm rows own it). A row left by a failure here is
      // a harmless copy: the local delete and purge never remove run data a firm row owns (`firmOwnsRun`).
      for (const id of imported) await local?.delete(id).catch(() => false);
    })().catch((err: unknown) => {
      imports.delete(db);
      console.error("The local check history couldn't be imported; it will be tried again.", errorSummary(err));
    });
    imports.set(db, done);
  }
  return done;
}
