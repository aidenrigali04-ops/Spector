import "server-only";
import { getRun } from "workflow/api";
import { after } from "next/server";
import { PostgresConnectorLinks, serverQueryable } from "@spector/db";
import { reconcile, workflowRuns, type RunLookup } from "@/lib/check-history";
import { purgeConnectorRuns } from "@/lib/connector/retention";
import { connectorOn } from "@/lib/connector/settings";
import { firmDbFromEnv } from "@/lib/db";
import { checkStoreFromEnv, firmOwnsRun, serverCheckStore, visibleTo, type CheckStore, type CheckViewer } from "@/lib/check-store";

type Env = Record<string, string | undefined>;

export const DEFAULT_RETENTION_DAYS = 30;
export const MAX_RETENTION_DAYS = 3650;
const PURGE_EVERY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

/**
 * How many days a finished check is kept: `SPECTOR_RETENTION_DAYS`, default 30, between 1 and 3650 (so the
 * cutoff date is always valid). A value that isn't a number falls back to the default; one out of range
 * becomes the nearest bound.
 */
export function retentionDays(env: Env): number {
  const raw = env.SPECTOR_RETENTION_DAYS?.trim();
  if (!raw) return DEFAULT_RETENTION_DAYS;
  const n = Number(raw);
  if (Number.isNaN(n)) return DEFAULT_RETENTION_DAYS;
  return Math.min(MAX_RETENTION_DAYS, Math.max(1, Math.floor(n)));
}

/**
 * What removing a run's saved data gives back: `removed` (its input, which holds the brief's text, its
 * outputs and its streams are gone), `running` (the run hasn't finished, nothing was removed) or
 * `missing` (the world answers that it has no such run). `missing` alone proves nothing about the text: a
 * restart or a wrong data folder looks the same, so `deleteCheck` asks for more before dropping the row.
 */
export interface RunData {
  removeData(id: string): Promise<"removed" | "running" | "missing">;
}

/**
 * The Workflow SDK's supported way to delete a finished run's data: `run.delete()` (docs: "Data
 * retention", "Deleting a finished run's data"). It clears the run's input, output and error, its steps'
 * and events' payloads and its streams; the run's id, status and timestamps stay. It never cancels a run
 * (an unfinished one answers `skipped`). Throws when the world couldn't delete, so the caller keeps the row.
 */
export const workflowRunData: RunData = {
  async removeData(id) {
    const run = getRun(id);
    if (!(await run.exists)) return "missing";
    const result = await run.delete();
    switch (result.outcome) {
      case "deleted":
      case "already_deleted":
      case "not_created":
        return "removed";
      case "skipped":
        return "running";
      case "not_found":
        return "missing";
      default:
        throw new Error("The run's saved data could not be removed.");
    }
  },
};

export type CheckRuns = RunLookup & RunData;

/** The Workflow world as everything delete and retention ask of a run. */
export const workflowCheckRuns: CheckRuns = { ...workflowRuns, ...workflowRunData };

export interface DeleteDeps {
  store: CheckStore;
  runs: CheckRuns;
  /** Who is deleting; undefined for no filter (the firm database off, or the server's own purge). */
  viewer?: CheckViewer;
  /**
   * Whether another store (the firm database) now owns this run: then only this store's index row goes,
   * never the run's data. Set for the local store while the firm database is on.
   */
  ownedElsewhere?: (id: string) => Promise<boolean>;
}

/** The run store couldn't be read, or can't be shown to be the one that holds this check's text. */
export class RunStoreUnavailableError extends Error {
  constructor() {
    super("The run store can't be vouched for, so the check's saved text may still be there.");
    this.name = "RunStoreUnavailableError";
  }
}

const ENDED = new Set(["completed", "failed", "cancelled"]);
const CORROBORATE_WITH = 20;

/**
 * Whether the run store is demonstrably the right one: it still holds the run of some other check in this
 * index. A store that lost its folder (a restart, a wrong data directory) holds none. Throws if it can't be read.
 */
async function holdsAnotherRun(store: CheckStore, runs: RunLookup, excludeId: string): Promise<boolean> {
  const others = (await store.list({ limit: CORROBORATE_WITH + 1 })).filter((r) => r.id !== excludeId).slice(0, CORROBORATE_WITH);
  for (const other of others) if ((await runs.status(other.id)) !== null) return true;
  return false;
}

/**
 * Deletes one check: the run's saved data in the Workflow store first (its input holds the brief's text),
 * then the index row. A row is never removed while the text may remain:
 * - a failure removing the data throws and leaves the row;
 * - "no such run" counts as gone only when the store is readable and still holds another check's run;
 *   otherwise (or when it can't be read) this throws `RunStoreUnavailableError` and the row stays.
 * A check the viewer can't see answers `not_found`, like an unknown id, and nothing is touched. A running
 * check is refused (`running`): it must finish first. A stale "running" row whose run can't be read throws
 * rather than answering `running`.
 */
export async function deleteCheck(id: string, deps: DeleteDeps): Promise<"deleted" | "not_found" | "running"> {
  const { store, runs, viewer } = deps;
  const found = await store.get(id, viewer);
  // Only the person who ran a check deletes it: a filed check a teammate can read is not theirs to delete.
  if (!found || !visibleTo(found, viewer)) return "not_found";
  // A local copy of a run the firm database holds (a claim or import that stopped part way): drop the copy only.
  if (await deps.ownedElsewhere?.(id)) {
    await store.delete(id);
    return "deleted";
  }
  const record = await reconcile(store, found, runs);
  if (record.state === "running") {
    // `reconcile` keeps a record as it is when the world can't be asked: ask again, and say so if it fails.
    const status = await runs.status(id);
    if (status !== null && ENDED.has(status)) throw new RunStoreUnavailableError();
    return "running";
  }
  const removed = await runs.removeData(id);
  if (removed === "running") return "running";
  if (removed === "missing" && !(await holdsAnotherRun(store, runs, id))) throw new RunStoreUnavailableError();
  await store.delete(id);
  return "deleted";
}

export interface PurgeDeps {
  store: CheckStore;
  runs: CheckRuns;
  retentionDays: number;
  /** As in `DeleteDeps`: a run another store owns loses only this store's row. */
  ownedElsewhere?: (id: string) => Promise<boolean>;
}

const lastPurge = new WeakMap<CheckStore, number>();

/**
 * Deletes every check that ended before the retention window, whoever owns it (server-wide). First it
 * settles the rows still marked running that started before the window, with the same `reconcile` a read
 * uses (a check nobody opened again is still "running" in the index): one whose run ended, failed, was
 * cancelled or is definitely gone becomes settled and is purged; one that is truly still running is kept.
 * Runs at most once an hour per store, never throws, and leaves a check whose run store can't be read, or
 * whose data won't go, for the next time. Answers how many were deleted.
 */
export async function purgeExpired(deps: PurgeDeps, now: Date = new Date()): Promise<number> {
  const { store, runs } = deps;
  const last = lastPurge.get(store);
  if (last !== undefined && now.getTime() - last < PURGE_EVERY_MS) return 0;
  lastPurge.set(store, now.getTime());
  let removed = 0;
  try {
    const cutoff = new Date(now.getTime() - deps.retentionDays * DAY_MS).toISOString();
    // A check that started before the cutoff and has since settled is expired whatever time it settled at.
    const expired = new Set<string>();
    for (const id of await store.listRunningBefore(cutoff)) {
      try {
        const record = await store.get(id);
        if (record && (await reconcile(store, record, runs, now)).state !== "running") expired.add(id);
      } catch {
        // This one stays until the next pass.
      }
    }
    for (const id of await store.listFinishedBefore(cutoff)) expired.add(id);
    for (const id of expired) {
      try {
        if ((await deleteCheck(id, { store, runs, ...(deps.ownedElsewhere ? { ownedElsewhere: deps.ownedElsewhere } : {}) })) === "deleted") removed += 1;
      } catch {
        // This one stays until the next pass.
      }
    }
  } catch {
    // The store couldn't be read; try again in an hour.
  }
  return removed;
}

/**
 * Runs the purge once the response has been sent (`after`), so a request never waits for it. Never throws:
 * a failure to schedule, or in the purge itself, is dropped.
 */
export function schedulePurge(env: Env): void {
  try {
    after(() => purgeExpiredFromEnv(env));
  } catch {
    // Outside a request there is nothing to schedule behind; the next request will.
  }
}

/**
 * The hourly purge for this server's stores: the local store (visitors' checks, or everyone's with the firm
 * database off), and the firm database as the server (members' checks, any owner's). Never throws.
 */
export async function purgeExpiredFromEnv(env: Env): Promise<void> {
  const days = retentionDays(env);
  try {
    const store = checkStoreFromEnv(env);
    const ownedElsewhere = await firmOwnsRun(env);
    if (store) await purgeExpired({ store, runs: workflowCheckRuns, retentionDays: days, ...(ownedElsewhere ? { ownedElsewhere } : {}) });
  } catch {
    // Retention never fails a request.
  }
  try {
    const firm = await serverCheckStore(env);
    if (firm) await purgeExpired({ store: firm, runs: workflowCheckRuns, retentionDays: days });
  } catch {
    // Retention never fails a request.
  }  await purgeConnectorRunsFromEnv(env, days);
}

let lastConnectorPurge = 0;

/** Connector checks past the window (lib/connector/retention), at most once an hour, where the connector is on. */
async function purgeConnectorRunsFromEnv(env: Env, days: number, now: Date = new Date()): Promise<void> {
  if (!connectorOn(env) || now.getTime() - lastConnectorPurge < PURGE_EVERY_MS) return;
  lastConnectorPurge = now.getTime();
  try {
    const store = new PostgresConnectorLinks(serverQueryable(() => firmDbFromEnv(env)));
    await purgeConnectorRuns({ store, runs: workflowRunData, retentionDays: days }, now);
  } catch {
    // Retention never fails a request.
  }
}

