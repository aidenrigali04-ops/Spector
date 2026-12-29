import type { MatterDraftResult } from "@spector/brain";
import { draftStep, type DraftDocumentInput } from "./draft-document-steps";

export type { DraftDocumentInput } from "./draft-document-steps";

/** What a finished draft run answers. `kind` tells it from any other run a link has started. */
export interface DraftDocumentOutput {
  kind: "draft";
  matter: string;
  sample: boolean;
  result: MatterDraftResult;
}

/**
 * A first draft from a matter's file, as a durable workflow (connector slice 3a): the assistant starts it and
 * collects the answer, so a long draft never holds a tool call open. The matter's sources travel in the run's
 * input and the draft in its output; both go with the run's data after the retention window, as a check's does.
 */
export async function draftDocumentWorkflow(input: DraftDocumentInput): Promise<DraftDocumentOutput> {
  "use workflow";
  return { kind: "draft", matter: input.matterName, sample: input.sample, result: await draftStep(input) };
}
