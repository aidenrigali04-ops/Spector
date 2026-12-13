import {
  BrainError,
  ingestBatch,
  publicErrorMessage,
  RECORD_BATCH_PAGES,
  VerifyRejectedError,
  type RecordClaim,
} from "@spector/brain";
import { claimRecordProcessing, failRecordProcessing, finishRecordProcessing, highestRecordPage } from "@spector/db";
import { getStepMetadata } from "workflow";
import { firmDbFromEnv } from "@/lib/db";
import { ingestDeps, type IngestActor } from "@/lib/records-deps";

/**
 * A record's processing steps (see ingest-record.ts). Each returns plain JSON. Claiming, finishing and failing
 * need only the database, so a record can be failed even when the verify service or the page reader isn't set up.
 */

export interface IngestRecordInput extends IngestActor {
  fileId: string;
}

/** A batch's result: the record's page count and the next page to read, or why the record can't be read. */
export type BatchResult = { ok: true; pageCount: number; next: number } | { ok: false; reason: string };

const COULD_NOT_READ = "Spector couldn't read this record. Upload it again, or try later.";

function lastAttempt(): boolean {
  try {
    const { attempt, maxAttempts } = getStepMetadata();
    return attempt >= maxAttempts;
  } catch {
    return true;
  }
}

async function database() {
  const db = await firmDbFromEnv(process.env);
  if (!db) throw new BrainError("Records are not configured: the firm database is off", "config");
  return db;
}

/** Claims the record (or resumes it), with the first page not yet written. Null when there is nothing to do. */
export async function claimRecordStep(input: IngestRecordInput): Promise<{ claim: RecordClaim; next: number } | null> {
  "use step";
  const db = await database();
  const claim = await claimRecordProcessing(db, input.fileId);
  if (!claim) return null;
  return { claim, next: (await highestRecordPage(db, claim.id)) + 1 };
}

/**
 * Reads and stores the next batch of pages. It starts after the last page written, so a retry after a batch was
 * stored (and its step's result lost) goes on from there rather than writing the batch twice. A refusal about the
 * file itself, a configuration error or a failure on the last attempt comes back as `{ ok: false }`.
 */
export async function readBatchStep(input: IngestRecordInput, claim: RecordClaim): Promise<BatchResult> {
  "use step";
  let deps: Awaited<ReturnType<typeof ingestDeps>> | undefined;
  try {
    deps = await ingestDeps(input);
    const first = (await deps.pagesWritten(claim.id)) + 1;
    const pageCount = await ingestBatch(deps, claim, first, first + RECORD_BATCH_PAGES - 1);
    return { ok: true, pageCount, next: first + RECORD_BATCH_PAGES };
  } catch (err) {
    if (err instanceof VerifyRejectedError) return { ok: false, reason: err.message || COULD_NOT_READ };
    if (err instanceof BrainError) return { ok: false, reason: publicErrorMessage(err) };
    if (lastAttempt()) {
      console.error("A record couldn't be processed.", { fileId: claim.id, error: err instanceof Error ? err.name : "unknown" });
      return { ok: false, reason: COULD_NOT_READ };
    }
    throw err;
  } finally {
    if (deps) await deps.flush();
  }
}

export async function finishRecordStep(input: IngestRecordInput): Promise<void> {
  "use step";
  await finishRecordProcessing(await database(), input.fileId);
}

export async function failRecordStep(input: IngestRecordInput, reason: string): Promise<void> {
  "use step";
  await failRecordProcessing(await database(), input.fileId, reason);
}
