import "server-only";
import { getRun } from "workflow/api";
import { reconcile, workflowRuns, type RunLookup } from "@/lib/check-history";
import { checkStoreFromEnv, type CheckStore, type CheckViewer } from "@/lib/check-store";

type Env = Record<string, string | undefined>;

export const DEFAULT_RETENTION_DAYS = 30;
const PURGE_EVERY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

/**
 * How many days a finished check is kept: `SPECTOR_RETENTION_DAYS`, default 30, never below 1. A value
 * that isn't a number falls back to the default.
 */
export function retentionDays(env: Env): number {
  const raw = env.SPECTOR_RETENTION_DAYS?.trim();
  if (!raw) return DEFAULT_RETENTION_DAYS;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_RETENTION_DAYS;
  return Math.max(1, Math.floor(n));
}

/**
 * What removing a run's saved data gives back: `removed` (its input, which holds the brief's text, its
 * outputs and its streams are gone), `running` (the run hasn't finished, nothing was removed) or
 * `missing` (the world has no such run, so no text of it is kept).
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
}

/**
 * Deletes one check: the run's saved data in the Workflow store first (its input holds the brief's text),
 * then the index row. A row is never removed while the text may remain, so a failure removing the data
 * throws and leaves the row. A check the viewer can't see answers `not_found`, like an unknown id, and
 * nothing is touched. A running check is refused (`running`): it must finish first.
 */
export async function deleteCheck(id: string, deps: DeleteDeps): Promise<"deleted" | "not_found" | "running"> {
  const { store, runs, viewer } = deps;
  const found = await store.get(id, viewer);
  if (!found) return "not_found";
  const record = await reconcile(store, found, runs);
  if (record.state === "running") return "running";
  const removed = await runs.removeData(id);
  if (removed === "running") return "running";
  await store.delete(id);
  return "deleted";
}

export interface PurgeDeps {
  store: CheckStore;
  runs: CheckRuns;
  retentionDays: number;
}

const lastPurge = new WeakMap<CheckStore, number>();

/**
 * Deletes every finished check older than the retention window, whoever owns it (server-wide). Runs at
 * most once an hour per store, never throws, and leaves a check whose data won't go for the next time.
 * Answers how many were deleted.
 */
export async function purgeExpired(deps: PurgeDeps, now: Date = new Date()): Promise<number> {
  const { store, runs } = deps;
  const last = lastPurge.get(store);
  if (last !== undefined && now.getTime() - last < PURGE_EVERY_MS) return 0;
  lastPurge.set(store, now.getTime());
  let removed = 0;
  try {
    const cutoff = new Date(now.getTime() - deps.retentionDays * DAY_MS).toISOString();
    for (const id of await store.listFinishedBefore(cutoff)) {
      try {
        if ((await deleteCheck(id, { store, runs })) === "deleted") removed += 1;
      } catch {
        // This one stays until the next pass.
      }
    }
  } catch {
    // The store couldn't be read; try again in an hour.
  }
  return removed;
}

/** The hourly purge for this server's store, from the request that triggers it. Never throws. */
export async function purgeExpiredFromEnv(env: Env): Promise<void> {
  try {
    const store = checkStoreFromEnv(env);
    if (store) await purgeExpired({ store, runs: workflowCheckRuns, retentionDays: retentionDays(env) });
  } catch {
    // Retention never fails a request.
  }
}
