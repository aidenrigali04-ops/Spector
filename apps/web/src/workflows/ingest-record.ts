import type { IngestOutcome, RecordClaim } from "@spector/brain";
import { PAGES_LEFT } from "@/lib/record-reasons";
import { claimRecordStep, failRecordStep, finishRecordStep, readBatchStep, readUnreadStep, readWordStep, type IngestRecordInput } from "./ingest-record-steps";

export type { IngestRecordInput } from "./ingest-record-steps";

/**
 * A matter record's processing as a durable workflow: claim it, read its pages a batch at a time (text layer
 * first, the page reader for a scanned page, quality decided in code), then mark it ready. A Word file has no page
 * images, so it's read here, all its pages at once. A record that's refused (it isn't the file that was filed, it
 * doesn't open) is marked failed with the reason. A batch interrupted by a deploy or a crash resumes after the last
 * page stored, and one that never ends, however often it's tried, fails the record too: nobody waits on it for good.
 *
 * Somebody can ask for a second reading (`again`). One of a record that failed goes on after the last page stored, then
 * takes the pages that were left unread for the client's choice about AI. One of a ready record takes only those, and
 * leaves it ready whatever happens, with what it couldn't do beside it: its other pages are in use.
 * Network and time live in steps.
 */
export async function ingestRecordWorkflow(input: IngestRecordInput): Promise<IngestOutcome> {
  "use workflow";
  try {
    const started = await claimRecordStep(input);
    if (!started) return { outcome: "skipped" };
    let next = started.next;
    let pageCount = input.again === "pages" ? next - 1 : Number.POSITIVE_INFINITY;
    while (next <= pageCount) {
      const batch = started.word ? await readWordStep(started.claim) : await readBatchStep(input, started.claim);
      if (!batch.ok) return { outcome: "failed", reason: await failRecordStep(input, batch.reason) };
      pageCount = batch.pageCount;
      next = batch.next;
    }
    await (input.again ? finishRecordStep(input, await readUnread(input, started.claim)) : finishRecordStep(input));
    return { outcome: "ready", pages: pageCount };
  } catch {
    if (input.again === "pages") {
      await finishRecordStep(input, PAGES_LEFT);
      return { outcome: "ready", pages: 0 };
    }
    // The steps answer for what they can. Here a step ended without an answer, on its last try: the server went down under it.
    return { outcome: "failed", reason: await failRecordStep(input) };
  }
}

/** Reads the pages that were left unread; what it says is why some still are, or null. */
async function readUnread(input: IngestRecordInput, claim: RecordClaim): Promise<string | null> {
  try {
    for (let after = 0; ; ) {
      const batch = await readUnreadStep(input, claim, after);
      if (!batch.ok) return batch.reason;
      if (batch.after === null) return null;
      after = batch.after;
    }
  } catch {
    return PAGES_LEFT;
  }
}
