import {
  BrainError,
  ingestBatch,
  publicErrorMessage,
  readerIsBusy,
  readPagesAgain,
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
  readUnreadPage,
  unreadRecordPages,
  WORD_TYPE,
  writeRecordPages,
  type SecondReading,
} from "@spector/db";
import { createHash } from "node:crypto";
import { getStepMetadata, RetryableError } from "workflow";
import { firmDbFromEnv } from "@/lib/db";
import { evidenceStore } from "@/lib/evidence-storage";
import { COULD_NOT_READ, DECLINED_PAGE, PAGES_LEFT, SPENDING_LIMIT } from "@/lib/record-reasons";
import { ingestDeps, type IngestActor } from "@/lib/records-deps";
import { readWordPages, WordPagesError } from "@/server/records/word-pages";

/**
 * A record's processing steps (see ingest-record.ts). Each returns plain JSON. Claiming, finishing and failing
 * need only the database, so a record can be failed even when the verify service or the page reader isn't set up.
 */

export interface IngestRecordInput extends IngestActor {
  fileId: string;
  /** Somebody asked for it to be read a second time, and what for. The actor is whoever asked. */
  again?: SecondReading;
}

/** A batch's result: the record's page count and the next page to read, or why the record can't be read. */
export type BatchResult = { ok: true; pageCount: number; next: number } | { ok: false; reason: string };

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
  if (err instanceof BrainError && err.code === "config") return { ok: false, reason: publicErrorMessage(err) };
  if (err instanceof BrainError && err.code === "spend_cap") return { ok: false, reason: SPENDING_LIMIT };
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

/** A second reading's batch: the last page it looked at, null when none is left, or why it stopped. */
export type UnreadResult = { ok: true; after: number | null } | { ok: false; reason: string };

/**
 * Reads the next of a record's pages that were left unread because its client had said no to AI use, after page
 * `after`. Each is stored as it's read, so a retry goes on with the ones that are left. The client is asked about again
 * before each page, as at first: one who says no meanwhile has the rest left as they are.
 */
export async function readUnreadStep(input: IngestRecordInput, claim: RecordClaim, after: number): Promise<UnreadResult> {
  "use step";
  let deps: Awaited<ReturnType<typeof ingestDeps>> | undefined;
  try {
    const db = await database();
    const unread = await unreadRecordPages(db, claim.id, DECLINED_PAGE, after, RECORD_BATCH_PAGES);
    const first = unread[0];
    if (!first) return { ok: true, after: null };
    const batch = new Map(unread.filter((p) => p.pageNo < first.pageNo + RECORD_BATCH_PAGES).map((p) => [p.pageNo, p.revision]));
    deps = await ingestDeps(input);
    for (const page of await readPagesAgain(deps, claim, [...batch.keys()])) {
      if (page.qualityReason !== DECLINED_PAGE) await readUnreadPage(db, input.memberId, claim.id, batch.get(page.pageNo)!, page);
    }
    return { ok: true, after: Math.max(...batch.keys()) };
  } catch (err) {
    if (err instanceof VerifyRejectedError) return { ok: false, reason: PAGES_LEFT };
    const refused = refusal(err, claim);
    return { ok: false, reason: refused.ok || refused.reason === COULD_NOT_READ ? PAGES_LEFT : refused.reason };
  } finally {
    if (deps) await deps.flush();
  }
}
readUnreadStep.maxRetries = WAITS;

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

/** Marks the record ready; `note` is what a second reading of it couldn't do. */
export async function finishRecordStep(input: IngestRecordInput, note: string | null = null): Promise<void> {
  "use step";
  await onceItAnswers(async () => finishRecordProcessing(await database(), input.fileId, note));
}
finishRecordStep.maxRetries = DATABASE_WAITS;

/** Marks the record failed, and gives back why. */
export async function failRecordStep(input: IngestRecordInput, reason: string = COULD_NOT_READ): Promise<string> {
  "use step";
  await onceItAnswers(async () => failRecordProcessing(await database(), input.fileId, reason));
  return reason;
}
failRecordStep.maxRetries = DATABASE_WAITS;
