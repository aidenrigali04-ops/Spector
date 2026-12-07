import "server-only";
import { getRun } from "workflow/api";
import { reconcile, settlementFrom, workflowRuns, type RunLookup } from "@/lib/check-history";
import type { CheckRecord } from "@/lib/check-record";
import { visibleTo, type CheckStore, type CheckViewer } from "@/lib/check-store";
import { STOP_REASON } from "@/lib/checks-server";

/** What stopping a check asks of the world: the run lookups `reconcile` uses, and cancelling a run. */
export interface StopRuns extends RunLookup {
  cancel(id: string, reason: string): Promise<void>;
  /** When the run ended (read after the cancel); the stopped row and the stream's `run_stopped` carry this time. */
  completedAt?(id: string): Promise<Date | undefined>;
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
 * `run_stopped` came after the last event, never as failed), dated by the run's completion time. Cancelling
 * also stops new work: the steps ask the run's status before each citation and model call (`deps.stopped`).
 * A run whose events already hold `run_completed` or `run_failed` is settled as that and not cancelled.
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
  // Only the person who ran a check stops it: a filed check a teammate can read answers like an unknown one.
  if (!found || !visibleTo(found, viewer)) return "not_found";
  const record: CheckRecord = await reconcile(store, found, runs, now);
  if (record.state !== "running") return "finished";
  if ((await runs.status(id)) === null) return "not_found";

  // A run that has already written its own last event is finishing by itself: it is settled as that, never
  // as stopped, and is not cancelled.
  const written = (await runs.events(id).catch(() => null)) ?? [];
  const ended = written.find((e) => e.type === "run_completed" || e.type === "run_failed");
  if (ended) {
    const settlement = settlementFrom(ended.type === "run_completed" ? "completed" : "failed", written, now);
    if (settlement) await store.settle(id, settlement).catch(() => false);
    return "finished";
  }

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
    const events = (await runs.events(id).catch(() => null)) ?? written;
    const completed = await runs.completedAt?.(id).catch(() => undefined);
    const settlement = settlementFrom("cancelled", events, now, completed?.toISOString());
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
  async completedAt(id) {
    return await getRun(id).completedAt;
  },
};
