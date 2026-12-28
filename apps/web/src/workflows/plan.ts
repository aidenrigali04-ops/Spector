import type { TreatmentOutcome, TreatmentStore } from "@spector/brain";
import type { RunEvent } from "@spector/core";

/**
 * Pure helpers for the cite-check workflow. The workflow function runs in the Workflow SDK's sandbox and
 * is replayed, so it imports only this file (type-only imports from the Brain are erased) and its steps.
 */

/** Treatment attempts after the first, at most; the last is always final (as in `runCiteCheck`). */
export const MAX_TREATMENT_ATTEMPTS = 5;

/**
 * One step's events as the single stream chunk the emit step writes: JSON lines. The same recorded events
 * always give the same bytes, so a retried write is an exact duplicate that readers drop by seq.
 */
export function batchChunk(events: readonly RunEvent[]): string {
  return events.map((e) => JSON.stringify(e)).join("\n");
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------------------------------------
// R33: settled treatment outcomes carried between steps

/**
 * Settled treatment outcomes, keyed as the Brain keys them (case and citation). Plain JSON, so it can be a
 * step's argument and return value: a case cited in two batch steps is searched once per run.
 */
export type CarriedTreatment = Record<string, TreatmentOutcome>;

const settledOnly = (outcomes: CarriedTreatment): CarriedTreatment =>
  Object.fromEntries(Object.entries(outcomes).filter(([, o]) => !o.retryAt));

/**
 * A treatment store for one step: answers from what earlier steps carried in, and collects what this step
 * settles (`settled()`) so the workflow can carry it on. A rate-limited outcome is never carried, in or out.
 */
export function carriedStore(carried: CarriedTreatment): { store: TreatmentStore; settled(): CarriedTreatment } {
  const known = new Map(Object.entries(settledOnly(carried)));
  const added: CarriedTreatment = {};
  return {
    store: {
      async get(key) {
        return known.get(key);
      },
      async set(key, outcome) {
        if (outcome.retryAt) return;
        known.set(key, outcome);
        added[key] = outcome;
      },
    },
    settled: () => ({ ...added }),
  };
}

export function mergeCarried(carried: CarriedTreatment, settled: CarriedTreatment): CarriedTreatment {
  return { ...settledOnly(carried), ...settledOnly(settled) };
}

// ---------------------------------------------------------------------------------------------
// Look-up waits

/** Look-up attempts at most, the first included. The last one's result is kept whatever it says. */
export const MAX_LOOKUP_ATTEMPTS = 3;

/**
 * Whether to look the citations up again, and when (ms since the epoch; now or later). Null keeps the
 * attempt just made: no source asked to be tried again, this was the last attempt, or the source's time is
 * at or past the wait cap counted from when waiting started (it has said it will still be limiting when
 * the cap runs out, so the run goes on with those citations unchecked instead of holding for the whole cap).
 * A time that is past or unreadable is due now.
 */
export function planLookupRetry(input: {
  retryAt: string | null;
  now: number;
  waitStartedAt: number;
  capSeconds: number;
  attempt: number;
}): number | null {
  if (input.retryAt === null || input.attempt >= MAX_LOOKUP_ATTEMPTS) return null;
  const t = Date.parse(input.retryAt);
  const at = Number.isFinite(t) ? Math.max(t, input.now) : input.now;
  return at >= input.waitStartedAt + input.capSeconds * 1000 ? null : at;
}

// ---------------------------------------------------------------------------------------------
// Treatment waits

export interface TreatmentRetryPlan {
  /** When to run the next treatment step (ms since the epoch); now or later. */
  sleepUntil: number;
  /** The last attempt: still rate limited means out of coverage, and every badge is assigned. */
  finalAttempt: boolean;
  /** The pending citations to retry: those due by `sleepUntil`, or all of them on the final attempt. */
  due: string[];
}

/**
 * The next treatment attempt. Sleeps until the earliest `retryAt`, but never past the wait cap counted from
 * when waiting started. The attempt is final once the earliest `retryAt` reaches the cap, or on the
 * fifth attempt. A `retryAt` that is past or unreadable is due now.
 *
 * When the source's earliest `retryAt` is at or past the cap, waiting cannot help: the source has said it will
 * still be limiting when the cap runs out. The final attempt then runs now, so the run finishes (with those
 * citations marked as not checked) instead of holding for the whole cap first.
 */
export function planTreatmentRetry(input: {
  pending: ReadonlyArray<{ id: string; retryAt: string }>;
  now: number;
  waitStartedAt: number;
  capSeconds: number;
  attempt: number;
}): TreatmentRetryPlan {
  const { now } = input;
  const times = input.pending.map((p) => {
    const t = Date.parse(p.retryAt);
    return { id: p.id, at: Number.isFinite(t) ? Math.max(t, now) : now };
  });
  const earliest = times.length > 0 ? Math.min(...times.map((t) => t.at)) : now;
  const deadline = input.waitStartedAt + input.capSeconds * 1000;
  const finalAttempt = earliest >= deadline || input.attempt >= MAX_TREATMENT_ATTEMPTS;
  const sleepUntil = earliest >= deadline ? now : Math.max(now, earliest);
  const due = finalAttempt ? times.map((t) => t.id) : times.filter((t) => t.at <= sleepUntil).map((t) => t.id);
  return { sleepUntil, finalAttempt, due };
}
