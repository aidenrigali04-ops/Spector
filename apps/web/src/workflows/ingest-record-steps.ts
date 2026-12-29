import {
  BrainError,
  ingestBatch,
  publicErrorMessage,
  readerIsBusy,
  RECORD_BATCH_PAGES,
  VerifyBusyError,
  VerifyRejectedError,
  type RecordClaim,
} from "@spector/brain";
import {
  claimRecordProcessing,
  failRecordProcessing,
  finishRecordProcessing,
  highestRecordPage,
  WORD_TYPE,
  writeRecordPages,
} from "@spector/db";
import { createHash } from "node:crypto";
import { getStepMetadata, RetryableError } from "workflow";
import { firmDbFromEnv } from "@/lib/db";
import { evidenceStore } from "@/lib/evidence-storage";
import { ingestDeps, type IngestActor } from "@/lib/records-deps";
import { readWordPages, WordPagesError } from "@/server/records/word-pages";

/**
 * A record's processing steps (see ingest-record.ts). Each returns plain JSON. Claiming, finishing and failing
 * need only the database, so a record can be failed even when the verify service or the page reader isn't set up.
 */

export interface IngestRecordInput extends IngestActor {
  fileId: string;
}

/** A batch's result: the record's page count and the next page to read, or why the record can't be read. */
export type BatchResult = { ok: true; pageCount: number; next: number } | { ok: false; reason: string };

const COULD_NOT_READ = "Spector couldn't read this record. Remove it and add it again.";

/** Tries before a fault nobody expects ends the reading. What passes by itself is waited for much longer. */
const TRIES = 4;
/** About half an hour of a service that's busy, and an hour of a database that doesn't answer. */
const WAITS = 34;
const DATABASE_WAITS = 60;

function tries(): { attempt: number; last: boolean } {
  try {
    const { attempt, maxAttempts } = getStepMetadata();
    return { attempt, last: attempt >= maxAttempts };
  } catch {
    return { attempt: 1, last: true };
  }
}

/** Seconds until the next try, longer each time up to a minute, and not the same for records added together. */
function pause(attempt: number, id: string): number {
  return Math.min(5 * attempt, 60) + (parseInt(id.slice(-2), 16) || 0) % 15;
}

/** Why a record can't be read, when trying again won't help; otherwise the fault is thrown, and the step retried. */
function refusal(err: unknown, claim: RecordClaim): BatchResult {
  const { attempt, last } = tries();
  if (!last) {
    if (err instanceof VerifyBusyError) throw new RetryableError("These pages wait for their turn.", { retryAfter: pause(attempt, claim.id) * 1000 });
    if (attempt % TRIES !== 0) {
      // Pages read before it was busy are read again, so it's asked a few times, not many.
      if (readerIsBusy(err)) throw new RetryableError("The page reader is busy.", { retryAfter: `${30 * (attempt % TRIES)}s` });
      if (!(err instanceof BrainError)) throw err;
    }
  }
  if (err instanceof BrainError) return { ok: false, reason: publicErrorMessage(err) };
  console.error("A record couldn't be processed.", { fileId: claim.id, error: err instanceof Error ? err.name : "unknown" });
  return { ok: false, reason: COULD_NOT_READ };
}

/** For a step that needs only the database: a record nobody could mark would say "Reading pages" for good. */
async function onceItAnswers<T>(step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (err) {
    if (tries().last) throw err;
    throw new RetryableError(`The database didn't answer (${err instanceof Error ? err.name : "unknown"}).`, { retryAfter: "1m" });
  }
}

async function database() {
  const db = await firmDbFromEnv(process.env);
  if (!db) throw new BrainError("Records are not configured: the firm database is off", "config");
  return db;
}

/**
 * Claims the record (or resumes it), with the first page not yet written and whether it's a Word file. Null when there is
 * nothing to do.
 */
export async function claimRecordStep(input: IngestRecordInput): Promise<{ claim: RecordClaim; next: number; word: boolean } | null> {
  "use step";
  return onceItAnswers(async () => {
    const db = await database();
    const claim = await claimRecordProcessing(db, input.fileId);
    if (!claim) return null;
    return { claim, next: (await highestRecordPage(db, claim.id)) + 1, word: claim.type === WORD_TYPE };
  });
}
claimRecordStep.maxRetries = DATABASE_WAITS;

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
    return refusal(err, claim);
  } finally {
    if (deps) await deps.flush();
  }
}
readBatchStep.maxRetries = WAITS;

/** What the verify service says of a file it can't fetch, or that isn't the one that was filed. */
const NOT_STORED = "The record wasn't found in storage. Remove it and add it again.";
const NOT_THE_SAME = "The uploaded file doesn't match the record that was filed.";

/**
 * Reads a Word file and stores all its pages at once, so on a retry they're either all there or none is. The bytes are
 * checked against what was filed first, as the verify service does for the others.
 */
export async function readWordStep(claim: RecordClaim): Promise<BatchResult> {
  "use step";
  try {
    const db = await database();
    let count = await highestRecordPage(db, claim.id);
    if (!count) {
      const store = evidenceStore();
      if (!store) throw new BrainError("Records are not configured: record storage is not set up", "config");
      const data = await store.read(claim.storagePath);
      if (!data) return { ok: false, reason: NOT_STORED };
      if (createHash("sha256").update(data).digest("hex") !== claim.sha256) return { ok: false, reason: NOT_THE_SAME };
      const pages = readWordPages(data);
      await writeRecordPages(db, claim.id, pages);
      count = pages.length;
    }
    return { ok: true, pageCount: count, next: count + 1 };
  } catch (err) {
    if (err instanceof WordPagesError) return { ok: false, reason: err.message };
    return refusal(err, claim);
  }
}

export async function finishRecordStep(input: IngestRecordInput): Promise<void> {
  "use step";
  await onceItAnswers(async () => finishRecordProcessing(await database(), input.fileId));
}
finishRecordStep.maxRetries = DATABASE_WAITS;

/** Marks the record failed, and gives back why. */
export async function failRecordStep(input: IngestRecordInput, reason: string = COULD_NOT_READ): Promise<string> {
  "use step";
  await onceItAnswers(async () => failRecordProcessing(await database(), input.fileId, reason));
  return reason;
}
failRecordStep.maxRetries = DATABASE_WAITS;
