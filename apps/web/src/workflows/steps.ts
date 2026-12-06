import {
  BrainError,
  CHECK_BATCH_SIZE,
  citationWork,
  createRunMemo,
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
import { citeCheckDeps, type RunContext } from "@/lib/checks-deps";
import { carriedStore, chunk, type CarriedTreatment } from "./plan";

/**
 * The cite-check workflow's steps: one per Brain stage. Each step
 * - builds its own deps and a `RunEmitter` starting at the seq the previous step returned;
 * - buffers its events and writes them to the run's stream once, as one chunk of JSON lines, after the
 *   stage has finished (R32). A retried step re-emits its whole batch from the same seq, so a reader that
 *   drops seqs it has already seen never mixes two attempts;
 * - returns only plain JSON (the workflow replays from these values).
 *
 * A stage that throws is retried, except a configuration error (a BrainError) or a throw on the last
 * attempt: those come back as `{ ok: false, error }`, with the public message only, and the workflow fails
 * the run. Provider names, model ids and upstream error text never reach the stream.
 */

export type StepResult<T> = { ok: true; nextSeq: number; value: T } | { ok: false; error: string };

export interface BatchResult {
  pendingTreatment: PendingTreatment[];
  /** Treatment outcomes this step settled, to carry into later steps (R33). Never a rate-limited one. */
  settled: CarriedTreatment;
}

function lastAttempt(): boolean {
  try {
    const { attempt, maxAttempts } = getStepMetadata();
    return attempt >= maxAttempts;
  } catch {
    return true;
  }
}

/** Writes one step's events to the run's stream as a single chunk, so a batch lands whole or not at all. */
async function writeBatch(events: readonly RunEvent[]): Promise<void> {
  if (events.length === 0) return;
  const writer = getWritable<string>().getWriter();
  try {
    await writer.write(events.map((e) => JSON.stringify(e)).join("\n"));
  } finally {
    writer.releaseLock();
  }
}

async function runStage<T>(
  ctx: RunContext,
  seq: number,
  fn: (emitter: RunEmitter, deps: CiteCheckDeps) => Promise<T>,
): Promise<StepResult<T>> {
  const sink = new MemorySink();
  const emitter = new RunEmitter(ctx.runId, [sink], undefined, { startSeq: seq });
  let value: T;
  try {
    value = await fn(emitter, await citeCheckDeps(ctx));
  } catch (err) {
    if (err instanceof BrainError || lastAttempt()) return { ok: false, error: publicErrorMessage(err) };
    throw err;
  }
  await writeBatch(sink.events);
  return { ok: true, nextSeq: emitter.nextSeq, value };
}

export async function startStep(
  ctx: RunContext,
  seq: number,
  documentName: string,
): Promise<StepResult<{ startedAt: number }>> {
  "use step";
  return runStage(ctx, seq, async (emitter) => {
    const startedAt = Date.now();
    await stageStart(emitter, { documentName, spectorModel: ctx.spectorModel, citationLimit: ctx.maxCitations });
    return { startedAt };
  });
}

export async function findStep(ctx: RunContext, seq: number, text: string): Promise<StepResult<FoundCitation[]>> {
  "use step";
  return runStage(ctx, seq, (emitter, deps) => stageFind(emitter, text, deps));
}

/** Looks the citations up and returns the check work, already in batches of four. */
export async function lookUpStep(
  ctx: RunContext,
  seq: number,
  text: string,
  citations: FoundCitation[],
): Promise<StepResult<CitationWork[][]>> {
  "use step";
  return runStage(ctx, seq, async (emitter, deps) => {
    const lookups = await stageLookUp(emitter, text, citations, deps);
    return chunk(citationWork(citations, lookups, deps.maxCitations), CHECK_BATCH_SIZE);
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
    const { pendingTreatment } = await stageTreatment(emitter, pending, deps, finalAttempt, createRunMemo(store));
    return { pendingTreatment, settled: settled() };
  });
}

export async function finishStep(ctx: RunContext, seq: number, startedAt: number): Promise<StepResult<null>> {
  "use step";
  return runStage(ctx, seq, async (emitter) => {
    await stageFinish(emitter, startedAt);
    return null;
  });
}

/**
 * Ends the run with `run_failed` at `seq`. `error` is already a public message (from a step); null means a
 * failure the workflow could not name, which gets the generic message.
 */
export async function failStep(ctx: RunContext, seq: number, error: string | null): Promise<void> {
  "use step";
  const sink = new MemorySink();
  const emitter = new RunEmitter(ctx.runId, [sink], undefined, { startSeq: seq });
  await emitter.emit({ type: "run_failed", error: error ?? publicErrorMessage(undefined) });
  await writeBatch(sink.events);
}
