import type { CitationWork, FoundCitation, PendingTreatment } from "@spector/brain";
import type { RunEvent, RunMode, SpectorModelId } from "@spector/core";
import { mergeCarried, planLookupRetry, planTreatmentRetry, type CarriedTreatment } from "./plan";

/**
 * The cite-check run's order of steps, as a plain function over its steps, so it can be tested with a fake
 * step runner. The workflow function (`cite-check.ts`) calls it with the real `"use step"` functions.
 * Imports are type-only (erased) apart from `./plan`, so it is safe in the workflow sandbox.
 *
 * Replay safety (R32): a stage step never writes to the stream. It returns its events in its result, and
 * the workflow passes them to `emit`, a step that only writes them. A step's result is recorded once, so the
 * events, `nextSeq`, pending treatment and the treatment carry all come from the same attempt, and a retried
 * `emit` writes byte-identical events that readers drop by seq.
 */

/** What every step of one run knows about it. Plain JSON: it crosses workflow steps. */
export interface RunContext {
  runId: string;
  /** The depth the user chose; recorded on `run_started`. Optional so a run started by an older deploy replays. */
  mode?: RunMode;
  /** The internal profile that mode runs (`profileForMode`). */
  spectorModel: SpectorModelId;
  maxCitations: number;
  treatmentWaitCapSeconds: number;
  /** SPECTOR_TREATMENT_MAX_CASES. Optional so a run started by an older deploy replays (then the default, 3). */
  treatmentMaxCases?: number;
  /** The date treatment results are stated "as of" (YYYY-MM-DD), fixed when the run starts. */
  today: string;
}

/** What the start route passes in. Only text enters the workflow: uploads are extracted first. */
export interface CiteCheckInput {
  documentName: string;
  text: string;
  mode?: RunMode;
  spectorModel: SpectorModelId;
  /** SPECTOR_MAX_CITATIONS_PER_RUN, read when the run starts. */
  maxCitations: number;
  /** SPECTOR_TREATMENT_WAIT_CAP_SECONDS, read when the run starts. */
  treatmentWaitCapSeconds: number;
  /** SPECTOR_TREATMENT_MAX_CASES, read when the run starts. */
  treatmentMaxCases?: number;
  /** YYYY-MM-DD: treatment is stated as of this day. */
  today: string;
}

export type CiteCheckOutcome = { status: "completed" | "failed" };

/**
 * A stage step's recorded result: its events (not yet written) and the seq after them, or a failure with
 * its public message only. A failed attempt's events are never kept.
 */
export type StepResult<T> =
  { ok: true; nextSeq: number; events: RunEvent[]; value: T } | { ok: false; error: string };

/**
 * The look-up step's result: the work for the batch steps, and, when citations were left unchecked only
 * because a source was limiting requests, the earliest time it said to ask again and how many they are.
 */
export interface LookUpResult {
  batches: CitationWork[][];
  retry: { retryAt: string; citations: number } | null;
  /** How many citations this attempt left unchecked, for any reason: a later attempt is kept only if it leaves fewer. */
  unchecked: number;
}

/** A recorded result as if its step had started `by` seqs later: the waiting events written since took those seqs. */
function shifted<T>(result: StepResult<T>, by: number): StepResult<T> {
  if (!result.ok || by === 0) return result;
  return { ...result, nextSeq: result.nextSeq + by, events: result.events.map((e) => ({ ...e, seq: e.seq + by })) };
}

export interface BatchResult {
  pendingTreatment: PendingTreatment[];
  /** Treatment outcomes this step settled, to carry into later steps (R33). Never a rate-limited one. */
  settled: CarriedTreatment;
}

export interface CiteCheckSteps {
  start(
    ctx: RunContext,
    seq: number,
    documentName: string,
  ): Promise<StepResult<{ startedAt: number }>>;
  find(ctx: RunContext, seq: number, text: string): Promise<StepResult<FoundCitation[]>>;
  lookUp(
    ctx: RunContext,
    seq: number,
    text: string,
    citations: FoundCitation[],
    // The bare list is what a run started by an older deploy recorded: it replays as "nothing to retry".
  ): Promise<StepResult<LookUpResult | CitationWork[][]>>;
  checkBatch(
    ctx: RunContext,
    seq: number,
    work: CitationWork[],
    carried: CarriedTreatment,
  ): Promise<StepResult<BatchResult>>;
  treatment(
    ctx: RunContext,
    seq: number,
    pending: PendingTreatment[],
    finalAttempt: boolean,
    carried: CarriedTreatment,
  ): Promise<StepResult<BatchResult>>;
  finish(ctx: RunContext, seq: number, startedAt: number): Promise<StepResult<null>>;
  /** The `run_failed` event at `seq`: `error` is a public message, or null for the generic one. */
  fail(ctx: RunContext, seq: number, error: string | null): Promise<RunEvent[]>;
  /** Writes recorded events to the run's stream, as one chunk. */
  emit(events: RunEvent[]): Promise<void>;
  sleep(until: Date): Promise<void>;
  now(): number;
}

/** A stage that reported a failure: carries its public message. */
class StageFailed extends Error {}

/**
 * start → find → look up (again, up to three times in all, while a source is limiting requests and says to
 * ask again within the wait cap; an attempt that leaves no fewer citations unchecked ends the asking, and the
 * best attempt is the one kept) → batches of four → while treatment is rate limited and the total wait is
 * under the cap: sleep until the earliest retryAt, then the treatment step (the last attempt final) → finish.
 * The look-up and treatment waits each have the cap to themselves.
 *
 * A failure ends the run with one `run_failed`. If ending it fails too (the fail step or its emit throws),
 * that error is thrown and the run fails; the stream route then answers reconnects with 204.
 */
export async function runCiteCheckSteps(
  input: CiteCheckInput,
  runId: string,
  steps: CiteCheckSteps,
): Promise<CiteCheckOutcome> {
  const ctx: RunContext = {
    runId,
    ...(input.mode !== undefined ? { mode: input.mode } : {}),
    spectorModel: input.spectorModel,
    maxCitations: input.maxCitations,
    treatmentWaitCapSeconds: input.treatmentWaitCapSeconds,
    ...(input.treatmentMaxCases !== undefined
      ? { treatmentMaxCases: input.treatmentMaxCases }
      : {}),
    today: input.today,
  };
  let seq = 0;
  // Called as plain functions, never as `steps.x(...)`: the SDK serializes a step's `this` with its
  // arguments, and this object holds functions.
  const { start, find, lookUp, checkBatch, treatment, finish, fail, emit, sleep, now } = steps;

  /** Takes a recorded result: moves the seq past its events first, then writes them. */
  const take = async <T>(result: StepResult<T>): Promise<T> => {
    if (!result.ok) throw new StageFailed(result.error);
    seq = result.nextSeq;
    await emit(result.events);
    return result.value;
  };

  let failure: string | null;
  try {
    const { startedAt } = await take(await start(ctx, seq, input.documentName));
    const found = await take(await find(ctx, seq, input.text));
    // Only one look-up attempt is written, the one that left the fewest citations unchecked: an attempt's
    // events are not written until it is kept, so every citation is reported once. A later attempt can be
    // worse (a source that was limiting may now be unreachable), so it replaces the kept one only when it
    // leaves fewer unchecked, and one that does not ends the asking: waiting again would not help either.
    // Asking again sends the citation look-up again (it is not kept) for the citations the case index does
    // not hold; name searches and courts already settled are kept.
    const lookUpWaitStartedAt = now();
    let looked = await lookUp(ctx, seq, input.text, found);
    let lookedAtSeq = seq;
    for (let attempt = 1; looked.ok && !Array.isArray(looked.value) && looked.value.retry; attempt++) {
      const waitFrom = now();
      const until = planLookupRetry({
        retryAt: looked.value.retry.retryAt,
        now: waitFrom,
        waitStartedAt: lookUpWaitStartedAt,
        capSeconds: ctx.treatmentWaitCapSeconds,
        attempt,
      });
      if (until === null) break;
      if (until > waitFrom) {
        await emit([
          {
            runId,
            seq,
            at: new Date(waitFrom).toISOString(),
            type: "source_waiting",
            until: new Date(until).toISOString(),
            citations: looked.value.retry.citations,
          },
        ]);
        seq += 1;
        await sleep(new Date(until));
      }
      const again = await lookUp(ctx, seq, input.text, found);
      const better = again.ok && !Array.isArray(again.value) && again.value.unchecked < looked.value.unchecked;
      if (!better) break;
      looked = again;
      lookedAtSeq = seq;
    }
    const lookedUp = await take(shifted(looked, seq - lookedAtSeq));
    const batches = Array.isArray(lookedUp) ? lookedUp : lookedUp.batches;

    let carried: CarriedTreatment = {};
    let pending: PendingTreatment[] = [];
    for (const work of batches) {
      const checked = await take(await checkBatch(ctx, seq, work, carried));
      carried = mergeCarried(carried, checked.settled);
      pending.push(...checked.pendingTreatment);
    }

    // Pending citations stay in document order across retries.
    const order = new Map(pending.map((p, i) => [p.id, i]));
    const waitStartedAt = now();
    for (let attempt = 1; pending.length > 0; attempt++) {
      const plan = planTreatmentRetry({
        pending,
        now: now(),
        waitStartedAt,
        capSeconds: ctx.treatmentWaitCapSeconds,
        attempt,
      });
      const waitFrom = now();
      if (plan.sleepUntil > waitFrom) {
        // Say why the run has gone quiet: a wait with no word reads as a stall.
        await emit([
          {
            runId,
            seq,
            at: new Date(waitFrom).toISOString(),
            type: "source_waiting",
            until: new Date(plan.sleepUntil).toISOString(),
            citations: pending.length,
          },
        ]);
        seq += 1;
        await sleep(new Date(plan.sleepUntil));
      }
      const due = new Set(plan.due);
      const retried = await take(
        await treatment(
          ctx,
          seq,
          pending.filter((p) => due.has(p.id)),
          plan.finalAttempt,
          carried,
        ),
      );
      carried = mergeCarried(carried, retried.settled);
      pending = [...pending.filter((p) => !due.has(p.id)), ...retried.pendingTreatment].sort(
        (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      );
    }

    await take(await finish(ctx, seq, startedAt));
    return { status: "completed" };
  } catch (err) {
    // A step that reported a failure has a public message. Anything else (a step that could not finish even
    // after its retries) may carry upstream text, so it gets the generic message.
    failure = err instanceof StageFailed ? err.message : null;
  }

  // Outside the try: if failing the run throws, it is not retried here; the run fails.
  await emit(await fail(ctx, seq, failure));
  return { status: "failed" };
}
