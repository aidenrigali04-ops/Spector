import "server-only";
import { join } from "node:path";
import type { CheckState, RunMode, StatusCounts } from "@spector/core";
import type { CheckRecord } from "@/lib/check-record";
import { checkStoreAllowed } from "@/lib/checks-server";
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
