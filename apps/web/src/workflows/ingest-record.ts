import type { IngestOutcome } from "@spector/brain";
import { claimRecordStep, failRecordStep, finishRecordStep, readBatchStep, type IngestRecordInput } from "./ingest-record-steps";

export type { IngestRecordInput } from "./ingest-record-steps";

/**
 * A matter record's processing as a durable workflow: claim it, read its pages a batch at a time (text layer
 * first, the page reader for a scanned page, quality decided in code), then mark it ready. A record the verify
 * service refuses (it isn't the file that was filed, it isn't a readable PDF) is marked failed with the reason.
 * A batch interrupted by a deploy or a crash resumes after the last page stored. Network and time live in steps.
 */
export async function ingestRecordWorkflow(input: IngestRecordInput): Promise<IngestOutcome> {
  "use workflow";
  const started = await claimRecordStep(input);
  if (!started) return { outcome: "skipped" };
  let next = started.next;
  let pageCount = Number.POSITIVE_INFINITY;
  while (next <= pageCount) {
    const batch = await readBatchStep(input, started.claim);
    if (!batch.ok) {
      await failRecordStep(input, batch.reason);
      return { outcome: "failed", reason: batch.reason };
    }
    pageCount = batch.pageCount;
    next = batch.next;
  }
  await finishRecordStep(input);
  return { outcome: "ready", pages: pageCount };
}
