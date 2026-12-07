import "server-only";
import { getRun } from "workflow/api";
import { reconcile, settlementFrom, workflowRuns, type RunLookup } from "@/lib/check-history";
import type { CheckRecord } from "@/lib/check-record";
import type { CheckStore, CheckViewer } from "@/lib/check-store";
import { STOP_REASON } from "@/lib/checks-server";

/** What stopping a check asks of the world: the run lookups `reconcile` uses, and cancelling a run. */
export interface StopRuns extends RunLookup {
  cancel(id: string, reason: string): Promise<void>;
}

export interface StopDeps {
  store: CheckStore;
  runs: StopRuns;
  /** Who is stopping; undefined for no filter (the firm database off). */
  viewer?: CheckViewer;
  now?: Date;
}

const ENDED = new Set(["completed", "failed", "cancelled"]);

/**
 * Stops one running check: cancels its run once, then settles its history row as stopped (counted as if a
 * `run_stopped` came after the last event, never as failed).
 * - `not_found`: no such check, one the viewer can't see, or a run the world doesn't have. Nothing is cancelled.
 * - `finished`: the check had already ended (finished, stopped or not finished), or its run ended while the
 *   cancel was going in. Nothing more is cancelled.
 * - `stopped`: the run was cancelled. If only settling the row fails the cancel still stands and the answer
 *   is `stopped`; the next read of the check settles the row (`reconcile`).
 * Throws when the run couldn't be cancelled; the check stays running.
 */
export async function stopCheck(id: string, deps: StopDeps): Promise<"stopped" | "not_found" | "finished"> {
  const { store, runs, viewer } = deps;
  const now = deps.now ?? new Date();
  const found = await store.get(id, viewer);
  if (!found) return "not_found";
  const record: CheckRecord = await reconcile(store, found, runs, now);
  if (record.state !== "running") return "finished";
  if ((await runs.status(id)) === null) return "not_found";

  try {
    await runs.cancel(id, STOP_REASON);
  } catch (err) {
    // The run may have ended in the moment between the check and the cancel: that is a finished check.
    const status = await runs.status(id).catch(() => null);
    if (status !== null && ENDED.has(status)) {
      await reconcile(store, record, runs, now);
      return "finished";
    }
    throw err;
  }

  try {
    const events = (await runs.events(id).catch(() => null)) ?? [];
    const settlement = settlementFrom("cancelled", events, now);
    if (settlement) await store.settle(id, settlement);
  } catch {
    // The run is cancelled; reading the check settles it later.
  }
  return "stopped";
}

/** The Workflow world as everything stopping a check asks of a run: its lookups, and `run.cancel`. */
export const workflowStopRuns: StopRuns = {
  ...workflowRuns,
  async cancel(id, reason) {
    await getRun(id).cancel({ cancelReason: reason });
  },
};
