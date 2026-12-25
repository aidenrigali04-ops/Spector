import type { IngestOutcome } from "@spector/brain";
import { claimRecordStep, failRecordStep, finishRecordStep, readBatchStep, readWordStep, type IngestRecordInput } from "./ingest-record-steps";

export type { IngestRecordInput } from "./ingest-record-steps";

/**
 * A matter record's processing as a durable workflow: claim it, read its pages a batch at a time (text layer
 * first, the page reader for a scanned page, quality decided in code), then mark it ready. A Word file has no page
 * images, so it's read here, all its pages at once. A record that's refused (it isn't the file that was filed, it
 * doesn't open) is marked failed with the reason. A batch interrupted by a deploy or a crash resumes after the last
 * page stored, and one that never ends, however often it's tried, fails the record too: nobody waits on it for good.
 * Network and time live in steps.
 */
export async function ingestRecordWorkflow(input: IngestRecordInput): Promise<IngestOutcome> {
  "use workflow";
  try {
    const started = await claimRecordStep(input);
    if (!started) return { outcome: "skipped" };
    let next = started.next;
    let pageCount = Number.POSITIVE_INFINITY;
    while (next <= pageCount) {
      const batch = started.word ? await readWordStep(started.claim) : await readBatchStep(input, started.claim);
      if (!batch.ok) return { outcome: "failed", reason: await failRecordStep(input, batch.reason) };
      pageCount = batch.pageCount;
      next = batch.next;
    }
    await finishRecordStep(input);
    return { outcome: "ready", pages: pageCount };
  } catch {
    // The steps answer for what they can. Here a step ended without an answer, on its last try: the server went down under it.
    return { outcome: "failed", reason: await failRecordStep(input) };
  }
}
