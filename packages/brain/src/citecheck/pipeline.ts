import type { RunEvent } from "@spector/core";
import { MemorySink, RunEmitter, type RunEventSink } from "../events";
import { publicErrorMessage } from "../providers/types";
import {
  CHECK_BATCH_SIZE,
  citationWork,
  stageCheckBatch,
  stageFind,
  stageFinish,
  stageLookUp,
  stageStart,
  stageTreatment,
  type CiteCheckDeps,
  type PendingTreatment,
} from "./stages";

export type { CiteCheckDeps } from "./stages";

export const DEFAULT_TREATMENT_WAIT_CAP_SECONDS = 600;
/** Treatment attempts after the first, at most; the last is always final. */
const MAX_TREATMENT_RETRIES = 5;

/** The wait cap: the deps' value, else SPECTOR_TREATMENT_WAIT_CAP_SECONDS, else 600 seconds. */
export function treatmentWaitCapSeconds(
  deps: Pick<CiteCheckDeps, "treatmentWaitCapSeconds">,
  env: Record<string, string | undefined> = process.env,
): number {
  if (deps.treatmentWaitCapSeconds !== undefined) return Math.max(0, deps.treatmentWaitCapSeconds);
  const fromEnv = Number(env.SPECTOR_TREATMENT_WAIT_CAP_SECONDS);
  return env.SPECTOR_TREATMENT_WAIT_CAP_SECONDS && Number.isFinite(fromEnv) && fromEnv >= 0
    ? fromEnv
    : DEFAULT_TREATMENT_WAIT_CAP_SECONDS;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Runs a whole cite check in-process (evals and tests; the app runs the same stages as workflow steps).
 *
 * Start → find → look up → batches of four → while treatment is rate limited: wait until its `retryAt`
 * (at most the wait cap in total), then retry it, the last time as the final attempt → finish. Each stage
 * gets its own emitter starting where the last one stopped, as workflow steps do, so seqs strictly increase.
 *
 * Failures inside one citation's checks stay with that check (`stageCheckBatch`). Anything thrown out of a
 * stage (find or look-up failing, a sink failing) ends the run with `run_failed` and a public message.
 * Returns every event emitted, in order.
 */
export async function runCiteCheck(
  input: { runId: string; documentName: string; text: string },
  deps: CiteCheckDeps,
  sinks: RunEventSink[],
): Promise<RunEvent[]> {
  // The memory sink goes first: it is written before any other sink can fail, so the returned log is whole.
  const memory = new MemorySink();
  const all: RunEventSink[] = [memory, ...sinks];
  const startedAt = Date.now();
  let seq = 0;

  const stage = async <T>(fn: (emitter: RunEmitter) => Promise<T>): Promise<T> => {
    const emitter = new RunEmitter(input.runId, all, undefined, { startSeq: seq });
    try {
      return await fn(emitter);
    } finally {
      seq = emitter.nextSeq;
    }
  };

  try {
    await stage((e) =>
      stageStart(e, {
        documentName: input.documentName,
        spectorModel: deps.spectorModel,
        citationLimit: deps.maxCitations,
      }),
    );
    const found = await stage((e) => stageFind(e, input.text, deps));
    const lookups = await stage((e) => stageLookUp(e, input.text, found, deps));

    let pending: PendingTreatment[] = [];
    for (const batch of chunks(citationWork(found, lookups, deps.maxCitations), CHECK_BATCH_SIZE)) {
      const { pendingTreatment } = await stage((e) => stageCheckBatch(e, batch, deps));
      pending.push(...pendingTreatment);
    }

    const deadline = Date.now() + treatmentWaitCapSeconds(deps) * 1000;
    for (let retry = 1; pending.length > 0; retry++) {
      const times = pending.map((p) => Date.parse(p.retryAt)).filter(Number.isFinite);
      const retryAt = times.length > 0 ? Math.max(...times) : Date.now();
      const finalAttempt = retryAt >= deadline || retry >= MAX_TREATMENT_RETRIES;
      await sleep(Math.min(retryAt, deadline) - Date.now());
      const waiting = pending;
      ({ pendingTreatment: pending } = await stage((e) => stageTreatment(e, waiting, deps, finalAttempt)));
    }

    await stage((e) => stageFinish(e, startedAt));
  } catch (err) {
    try {
      await new RunEmitter(input.runId, all, undefined, { startSeq: seq }).emit({
        type: "run_failed",
        error: publicErrorMessage(err),
      });
    } catch {
      // A failing sink: the memory sink, written first, still has the event.
    }
  }
  return memory.events;
}
