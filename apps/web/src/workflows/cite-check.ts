import { getWorkflowMetadata, sleep } from "workflow";
import { runCiteCheckSteps, type CiteCheckInput, type CiteCheckOutcome } from "./orchestrate";
import {
  checkBatchStep,
  emitStep,
  failStep,
  findStep,
  finishStep,
  lookUpStep,
  startStep,
  treatmentStep,
} from "./steps";

export type { CiteCheckInput, CiteCheckOutcome } from "./orchestrate";

/**
 * A cite check as a durable workflow: the same stages `runCiteCheck` runs in-process, one step each, in the
 * order `runCiteCheckSteps` sets out. Stage steps return their events; `emitStep` writes them, so every
 * event on the stream comes from a recorded step result (R32). This function only orchestrates: network,
 * time and randomness live in the steps (`Date.now()` and `sleep` are the SDK's deterministic ones), and
 * everything a step returns is plain JSON.
 */
export async function citeCheckWorkflow(input: CiteCheckInput): Promise<CiteCheckOutcome> {
  "use workflow";
  return runCiteCheckSteps(input, getWorkflowMetadata().workflowRunId, {
    start: startStep,
    find: findStep,
    lookUp: lookUpStep,
    checkBatch: checkBatchStep,
    treatment: treatmentStep,
    finish: finishStep,
    fail: failStep,
    emit: emitStep,
    sleep: (until) => sleep(until),
    now: () => Date.now(),
  });
}
