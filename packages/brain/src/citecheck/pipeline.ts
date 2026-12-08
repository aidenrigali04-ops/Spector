import type { RunEvent } from "@spector/core";
import { MemorySink, RunEmitter, type RunEventSink } from "../events";
import { BrainError, publicErrorMessage } from "../providers/types";
import {
  CHECK_BATCH_SIZE,
  citationWork,
  createRunMemo,
  treatmentCaseCap,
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
/** The most case citations one run may check (SPECTOR_MAX_CITATIONS_PER_RUN's default and ceiling). */
export const MAX_CITATIONS_PER_RUN = 150;
/** Treatment attempts after the first, at most; the last is always final. */
const MAX_TREATMENT_RETRIES = 5;

const configError = (message: string) => new BrainError(message, "config");

/**
 * The treatment wait cap in seconds: the deps' value, else SPECTOR_TREATMENT_WAIT_CAP_SECONDS, else 600.
 * A value that is not a finite number of seconds, zero or more, is a configuration error (thrown).
 */
export function treatmentWaitCapSeconds(
  deps: Pick<CiteCheckDeps, "treatmentWaitCapSeconds">,
  env: Record<string, string | undefined> = process.env,
): number {
  if (deps.treatmentWaitCapSeconds !== undefined) {
    const cap = deps.treatmentWaitCapSeconds;
    if (!Number.isFinite(cap) || cap < 0) {
      throw configError(`The treatment wait cap must be 0 seconds or more (got ${cap}).`);
    }
    return cap;
  }
  const raw = env.SPECTOR_TREATMENT_WAIT_CAP_SECONDS?.trim();
  if (!raw) return DEFAULT_TREATMENT_WAIT_CAP_SECONDS;
  const cap = Number(raw);
  if (!Number.isFinite(cap) || cap < 0) {
    throw configError(
      `SPECTOR_TREATMENT_WAIT_CAP_SECONDS must be 0 or more seconds (got "${raw}").`,
    );
  }
  return cap;
}

/**
 * Checks a run's limits before it starts: `maxCitations` an integer from 1 to 150 and a valid treatment
 * wait cap. Throws a configuration error (a BrainError with code "config") otherwise. `runCiteCheck` calls
 * it before `run_started`, so a misconfigured run never starts; whoever builds deps (the workflow) should
 * call it too. Returns the wait cap.
 */
export function validateCiteCheckDeps(
  deps: Pick<CiteCheckDeps, "maxCitations" | "treatmentWaitCapSeconds" | "treatmentMaxCases">,
  env: Record<string, string | undefined> = process.env,
): { treatmentWaitCapSeconds: number } {
  const max = deps.maxCitations;
  if (!Number.isInteger(max) || max < 1 || max > MAX_CITATIONS_PER_RUN) {
    throw configError(
      `maxCitations must be a whole number from 1 to ${MAX_CITATIONS_PER_RUN} (got ${max}).`,
    );
  }
  treatmentCaseCap(deps, env);
  return { treatmentWaitCapSeconds: treatmentWaitCapSeconds(deps, env) };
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
 * stage (find or look-up failing, a sink failing, a BrainError escaping a check) ends the run with
 * `run_failed` and a public message. Returns every event emitted, in order.
 *
 * Invalid limits (`validateCiteCheckDeps`) throw before anything is emitted: a configuration error, not a run.
 * The memo (one opinion fetch and one treatment check per case) lives for this run only.
 */
export async function runCiteCheck(
  input: { runId: string; documentName: string; text: string },
  deps: CiteCheckDeps,
  sinks: RunEventSink[],
): Promise<RunEvent[]> {
  // The memory sink goes first: it is written before any other sink can fail, so the returned log is whole.
  const { treatmentWaitCapSeconds: waitCap } = validateCiteCheckDeps(deps);
  const memo = createRunMemo();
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
        ...(deps.mode !== undefined ? { mode: deps.mode } : {}),
        citationLimit: deps.maxCitations,
      }),
    );
    const found = await stage((e) => stageFind(e, input.text, deps));
    const lookups = await stage((e) => stageLookUp(e, input.text, found, deps));

    let pending: PendingTreatment[] = [];
    // Citations whose support is reviewed go first (in document order), so those reviews start together; the
    // ones given a result without review (`supportPlan`) make no model call for it and follow.
    const work = citationWork(found, lookups, deps.maxCitations, treatmentCaseCap(deps));
    const unreviewed = (w: (typeof work)[number]) => {
      const plan = deps.supportPlan?.(w.citation);
      return plan !== undefined && "result" in plan;
    };
    const ordered = deps.supportPlan
      ? [...work.filter((w) => !unreviewed(w)), ...work.filter(unreviewed)]
      : work;
    for (const batch of chunks(ordered, CHECK_BATCH_SIZE)) {
      const { pendingTreatment } = await stage((e) => stageCheckBatch(e, batch, deps, memo));
      pending.push(...pendingTreatment);
    }

    const deadline = Date.now() + waitCap * 1000;
    for (let retry = 1; pending.length > 0; retry++) {
      const times = pending.map((p) => Date.parse(p.retryAt)).filter(Number.isFinite);
      const retryAt = times.length > 0 ? Math.max(...times) : Date.now();
      const finalAttempt = retryAt >= deadline || retry >= MAX_TREATMENT_RETRIES;
      await sleep(Math.min(retryAt, deadline) - Date.now());
      const waiting = pending;
      ({ pendingTreatment: pending } = await stage((e) =>
        stageTreatment(e, waiting, deps, finalAttempt, memo),
      ));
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
