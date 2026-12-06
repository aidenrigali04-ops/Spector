import type { PendingTreatment } from "@spector/brain";
import type { SpectorModelId } from "@spector/core";
import { getWorkflowMetadata, sleep } from "workflow";
import type { RunContext } from "@/lib/checks-deps";
import { mergeCarried, planTreatmentRetry, type CarriedTreatment } from "./plan";
import {
  checkBatchStep,
  failStep,
  findStep,
  finishStep,
  lookUpStep,
  startStep,
  treatmentStep,
} from "./steps";

/** What the start route passes in. Only text enters the workflow: uploads are extracted first. */
export interface CiteCheckInput {
  documentName: string;
  text: string;
  spectorModel: SpectorModelId;
  /** SPECTOR_MAX_CITATIONS_PER_RUN, read when the run starts. */
  maxCitations: number;
  /** SPECTOR_TREATMENT_WAIT_CAP_SECONDS, read when the run starts. */
  treatmentWaitCapSeconds: number;
  /** YYYY-MM-DD: treatment is stated as of this day. */
  today: string;
}

export type CiteCheckOutcome = { status: "completed" | "failed" };

/**
 * A cite check as a durable workflow: the same stages `runCiteCheck` runs in-process, one step each.
 *
 * start → find → look up → batches of four → while treatment is rate limited and the total wait is under
 * the cap: sleep until the earliest retryAt, then the treatment step (the last attempt final) → finish.
 *
 * Seqs continue across steps: each step starts at the seq the previous one returned. Settled treatment
 * outcomes are carried from step to step, so a case cited in two batches is searched once (R33). A step
 * that fails ends the run with `run_failed` and its public message. This function only orchestrates: all
 * network, time and randomness live in the steps, and everything a step returns is plain JSON.
 */
export async function citeCheckWorkflow(input: CiteCheckInput): Promise<CiteCheckOutcome> {
  "use workflow";

  const ctx: RunContext = {
    runId: getWorkflowMetadata().workflowRunId,
    spectorModel: input.spectorModel,
    maxCitations: input.maxCitations,
    treatmentWaitCapSeconds: input.treatmentWaitCapSeconds,
    today: input.today,
  };
  let seq = 0;

  const failed = async (error: string | null): Promise<CiteCheckOutcome> => {
    await failStep(ctx, seq, error);
    return { status: "failed" };
  };

  try {
    const started = await startStep(ctx, seq, input.documentName);
    if (!started.ok) return failed(started.error);
    seq = started.nextSeq;

    const found = await findStep(ctx, seq, input.text);
    if (!found.ok) return failed(found.error);
    seq = found.nextSeq;

    const batches = await lookUpStep(ctx, seq, input.text, found.value);
    if (!batches.ok) return failed(batches.error);
    seq = batches.nextSeq;

    let carried: CarriedTreatment = {};
    let pending: PendingTreatment[] = [];
    for (const work of batches.value) {
      const checked = await checkBatchStep(ctx, seq, work, carried);
      if (!checked.ok) return failed(checked.error);
      seq = checked.nextSeq;
      carried = mergeCarried(carried, checked.value.settled);
      pending.push(...checked.value.pendingTreatment);
    }

    // Pending citations stay in document order across retries.
    const order = new Map(pending.map((p, i) => [p.id, i]));
    const waitStartedAt = Date.now();
    for (let attempt = 1; pending.length > 0; attempt++) {
      const plan = planTreatmentRetry({
        pending,
        now: Date.now(),
        waitStartedAt,
        capSeconds: ctx.treatmentWaitCapSeconds,
        attempt,
      });
      if (plan.sleepUntil > Date.now()) await sleep(new Date(plan.sleepUntil));
      const due = new Set(plan.due);
      const retried = await treatmentStep(
        ctx,
        seq,
        pending.filter((p) => due.has(p.id)),
        plan.finalAttempt,
        carried,
      );
      if (!retried.ok) return failed(retried.error);
      seq = retried.nextSeq;
      carried = mergeCarried(carried, retried.value.settled);
      pending = [...pending.filter((p) => !due.has(p.id)), ...retried.value.pendingTreatment].sort(
        (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      );
    }

    const finished = await finishStep(ctx, seq, started.value.startedAt);
    if (!finished.ok) return failed(finished.error);
    return { status: "completed" };
  } catch {
    // A step that could not finish even after its retries: the message it threw may hold upstream text,
    // so the run fails with the generic public message.
    return failed(null);
  }
}
