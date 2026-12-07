import "server-only";
import { getRun } from "workflow/api";
import { reduceRun, runSummary, statusCounts, type RunEvent } from "@spector/core";
import type { CheckRecord } from "@/lib/check-record";
import { isGoneRecord, type CheckStore, type Settlement } from "@/lib/check-store";
import { eventsInChunk, runChunks, type RunStream } from "@/lib/checks-server";

/**
 * Every event a run has written so far, in seq order, or null when the run doesn't exist. Reads the run's
 * durable stream up to its current tail (never waits for more); a seq already read (a retried step
 * re-writing its batch) is skipped, as the stream route does.
 */
export async function readRunEvents(runId: string): Promise<RunEvent[] | null> {
  const run = getRun(runId);
  if (!(await run.exists)) return null;
  const stream: RunStream = run.getReadable({ startIndex: 0 });
  const events: RunEvent[] = [];
  let next = 0;
  for await (const chunk of runChunks(stream, () => run.status, { finished: true })) {
    for (const event of eventsInChunk(chunk)) {
      if (event.seq < next) continue;
      next = event.seq + 1;
      events.push(event);
    }
  }
  return events;
}

/**
 * How a check ended, from the world's run status and the run's events; null while it is still going.
 * - `completed` with `run_completed` → finished; `completed` without it, or `failed` → not_finished.
 * - `cancelled` → stopped: counted as if a `run_stopped` came after the last event.
 * `finishedAt` is `endedAt` when given (a stopped run's completion time, the one `run_stopped` carries), else
 * the last event's time, else `now`. Counts and summary cover what the events show.
 */
export function settlementFrom(status: string, events: readonly RunEvent[], now: Date, endedAt?: string): Settlement | null {
  let state: Settlement["state"];
  if (status === "completed") state = events.some((e) => e.type === "run_completed") ? "finished" : "not_finished";
  else if (status === "failed") state = "not_finished";
  else if (status === "cancelled") state = "stopped";
  else return null;

  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const last = sorted.at(-1);
  const finishedAt = endedAt ?? last?.at ?? now.toISOString();
  const log = [...sorted];
  if (state === "stopped" && !log.some((e) => e.type === "run_stopped")) {
    log.push({ runId: last?.runId ?? "unknown", seq: (last?.seq ?? -1) + 1, at: finishedAt, type: "run_stopped" });
  }

  let view = reduceRun(log);
  // A run that ended without finishing is summarised as not finished, never as still going or done.
  if (state === "not_finished") view = { ...view, status: "failed" };
  return { state, finishedAt, counts: statusCounts(view), summary: runSummary(view, finishedAt) };
}

/**
 * How long a check's run may be invisible before the check is settled as gone. A run data folder that
 * is briefly not visible (a restart in progress, a wrong working folder) must not end a live check.
 */
export const GONE_AFTER_MS = 10 * 60_000;

/** How `reconcile` asks the world about a run. `status` is null when the run doesn't exist. */
export interface RunLookup {
  status(id: string): Promise<string | null>;
  events(id: string): Promise<RunEvent[] | null>;
  /** When the run ended, if the world says; a cancelled run's row is dated by it (as the stop route dates it). */
  completedAt?(id: string): Promise<Date | undefined>;
}

/** The Workflow world as a `RunLookup`. */
export const workflowRuns: RunLookup = {
  async status(id) {
    const run = getRun(id);
    if (!(await run.exists)) return null;
    return await run.status;
  },
  events: readRunEvents,
  async completedAt(id) {
    return await getRun(id).completedAt;
  },
};

/**
 * A record as it stands now, so history never says "Checking" forever:
 * - A running record whose run has ended is settled with the run's result.
 * - A running record whose run can't be found, started more than `GONE_AFTER_MS` ago, is settled as gone
 *   ("not_finished", no finish time, zero counts). Younger ones stay running.
 * - A gone record whose run turns up ended gets its real result, once; a real result is never replaced.
 * If the world can't be asked, the record is returned as it is.
 */
export async function reconcile(
  store: CheckStore,
  record: CheckRecord,
  runs: RunLookup,
  now: Date = new Date(),
): Promise<CheckRecord> {
  const gone = isGoneRecord(record);
  if (record.state !== "running" && !gone) return record;
  try {
    const status = await runs.status(record.id);
    let settlement: Settlement | null;
    if (status === null) {
      // An unreadable start time is never "old enough": the check stays running.
      const age = now.getTime() - Date.parse(record.startedAt);
      if (gone || !(age > GONE_AFTER_MS)) return record;
      settlement = { ...settlementFrom("failed", [], now)!, finishedAt: null, summary: "", gone: true };
    } else {
      if (status === "pending" || status === "running") return record;
      const endedAt = status === "cancelled" ? (await runs.completedAt?.(record.id).catch(() => undefined))?.toISOString() : undefined;
      settlement = settlementFrom(status, (await runs.events(record.id)) ?? [], now, endedAt);
    }
    if (!settlement) return record;
    await store.settle(record.id, settlement);
    return (await store.get(record.id)) ?? { ...record, ...settlement, finishedAt: settlement.finishedAt };
  } catch {
    return record;
  }
}
