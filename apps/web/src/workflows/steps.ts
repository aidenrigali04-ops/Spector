import {
  BrainError,
  CHECK_BATCH_SIZE,
  citationWork,
  treatmentCaseCap,
  createRunMemo,
  lookupRetry,
  MemorySink,
  publicErrorMessage,
  RunEmitter,
  stageCheckBatch,
  stageFind,
  stageFinish,
  stageLookUp,
  stageStart,
  stageTreatment,
  type CiteCheckDeps,
  type CitationWork,
  type FoundCitation,
  type PendingTreatment,
} from "@spector/brain";
import type { RunEvent } from "@spector/core";
import { getStepMetadata, getWritable } from "workflow";
import { citeCheckDeps, runStopped } from "@/lib/checks-deps";
import { flushWorkLog } from "@/lib/work-log";
import type { BatchResult, LookUpResult, RunContext, StepResult } from "./orchestrate";
import { batchChunk, carriedStore, chunk, type CarriedTreatment } from "./plan";

/**
 * The cite-check workflow's steps: one per Brain stage, plus `emitStep` and `failStep`. Each stage step
 * - builds its own deps and a `RunEmitter` starting at the seq the workflow passes in;
 * - buffers its events and returns them, with the seq after them, in its result. It never writes to the
 *   stream: the workflow hands the recorded events to `emitStep` (R32, see orchestrate.ts);
 * - returns only plain JSON (the workflow replays from these values).
 *
 * A stage that throws is retried, except a configuration error (a BrainError) or a throw on the last
 * attempt: those come back as `{ ok: false, error }`, with the public message only, and the workflow fails
 * the run. Provider names, model ids and upstream error text never reach the stream.
 */

function lastAttempt(): boolean {
  try {
    const { attempt, maxAttempts } = getStepMetadata();
    return attempt >= maxAttempts;
  } catch {
    return true;
  }
}

/**
 * One stage with fresh deps. Before it returns (or throws) its AI work-log rows are written, waiting at most
 * WORK_LOG_FLUSH_MS: a step's process may be frozen as soon as it returns.
 */
async function runStage<T>(
  ctx: RunContext,
  seq: number,
  fn: (emitter: RunEmitter, deps: CiteCheckDeps) => Promise<T>,
): Promise<StepResult<T>> {
  const sink = new MemorySink();
  const emitter = new RunEmitter(ctx.runId, [sink], undefined, { startSeq: seq });
  let deps: CiteCheckDeps | undefined;
  try {
    deps = await citeCheckDeps(ctx, process.env, { stopped: runStopped(ctx.runId) });
    const value = await fn(emitter, deps);
    return { ok: true, nextSeq: emitter.nextSeq, events: sink.events, value };
  } catch (err) {
    if (err instanceof BrainError || lastAttempt())
      return { ok: false, error: publicErrorMessage(err) };
    throw err;
  } finally {
    if (deps) await flushWorkLog(deps.model);
  }
}

/**
 * Writes recorded events to the run's stream as one chunk, so a batch lands whole. Its only job: a retry
 * writes the same bytes again, which readers drop by seq.
 */
export async function emitStep(events: RunEvent[]): Promise<void> {
  "use step";
  if (events.length === 0) return;
  const writer = getWritable<string>().getWriter();
  try {
    await writer.write(batchChunk(events));
  } finally {
    writer.releaseLock();
  }
}

export async function startStep(
  ctx: RunContext,
  seq: number,
  documentName: string,
): Promise<StepResult<{ startedAt: number }>> {
  "use step";
  return runStage(ctx, seq, async (emitter) => {
    const startedAt = Date.now();
    await stageStart(emitter, {
      documentName,
      spectorModel: ctx.spectorModel,
      ...(ctx.mode !== undefined ? { mode: ctx.mode } : {}),
      citationLimit: ctx.maxCitations,
    });
    return { startedAt };
  });
}

export async function findStep(
  ctx: RunContext,
  seq: number,
  text: string,
): Promise<StepResult<FoundCitation[]>> {
  "use step";
  return runStage(ctx, seq, (emitter, deps) => stageFind(emitter, text, deps));
}

/** Looks the citations up and returns the check work, already in batches of four. */
export async function lookUpStep(
  ctx: RunContext,
  seq: number,
  text: string,
  citations: FoundCitation[],
): Promise<StepResult<LookUpResult>> {
  "use step";
  return runStage(ctx, seq, async (emitter, deps) => {
    const lookups = await stageLookUp(emitter, text, citations, deps);
    return {
      batches: chunk(
        citationWork(citations, lookups, deps.maxCitations, treatmentCaseCap(deps)),
        CHECK_BATCH_SIZE,
      ),
      retry: lookupRetry(lookups),
      unchecked: Object.values(lookups).filter((o) => o.kind === "uncertain").length,
    };
  });
}

export async function checkBatchStep(
  ctx: RunContext,
  seq: number,
  work: CitationWork[],
  carried: CarriedTreatment,
): Promise<StepResult<BatchResult>> {
  "use step";
  return runStage(ctx, seq, async (emitter, deps) => {
    const { store, settled } = carriedStore(carried);
    const { pendingTreatment } = await stageCheckBatch(emitter, work, deps, createRunMemo(store));
    return { pendingTreatment, settled: settled() };
  });
}

export async function treatmentStep(
  ctx: RunContext,
  seq: number,
  pending: PendingTreatment[],
  finalAttempt: boolean,
  carried: CarriedTreatment,
): Promise<StepResult<BatchResult>> {
  "use step";
  return runStage(ctx, seq, async (emitter, deps) => {
    const { store, settled } = carriedStore(carried);
    const { pendingTreatment } = await stageTreatment(
      emitter,
      pending,
      deps,
      finalAttempt,
      createRunMemo(store),
    );
    return { pendingTreatment, settled: settled() };
  });
}

export async function finishStep(
  ctx: RunContext,
  seq: number,
  startedAt: number,
): Promise<StepResult<null>> {
  "use step";
  return runStage(ctx, seq, async (emitter) => {
    await stageFinish(emitter, startedAt);
    return null;
  });
}

/**
 * The `run_failed` event at `seq`, for `emitStep` to write. `error` is already a public message (from a
 * step); null means a failure the workflow could not name, which gets the generic message.
 */
export async function failStep(
  ctx: RunContext,
  seq: number,
  error: string | null,
): Promise<RunEvent[]> {
  "use step";
  const sink = new MemorySink();
  const emitter = new RunEmitter(ctx.runId, [sink], undefined, { startSeq: seq });
  await emitter.emit({ type: "run_failed", error: error ?? publicErrorMessage(undefined) });
  return sink.events;
}
