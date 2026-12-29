"use server";

import {
  compareRecordPage,
  correctRecordPageText,
  PAGE_CORRECTION_REASON_MAX,
  PAGE_TEXT_MAX,
  type PageReadingResult,
  failRecordProcessing,
  fileRecord,
  getRecord,
  listRecords,
  PASSAGE_QUOTE_MAX,
  pickRecordPassage,
  refuseIfViewOnly,
  removeRecord,
  restoreRecord,
  startRecordProcessing,
  type RecordRow,
} from "@spector/db";
import { start } from "workflow/api";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { evidenceStore } from "@/lib/evidence-storage";
import { firmContext } from "@/lib/firm";
import { RECORD_FILE_TYPES, RECORD_MAX_BYTES, type RecordFileType } from "@/lib/record-files";
import { viewOnlyWords } from "@/server/crm/view-only";
import { ingestRecordWorkflow } from "@/workflows/ingest-record";

/*
 * A matter's records (track D, slice 1). Each action runs as the signed-in member; the database decides who
 * may read the matter. A walled matter and a missing one answer the same. The browser uploads a record's
 * bytes straight to storage with a signed link: they never pass through these actions.
 */

/** What the Records tab shows for a record. */
export type RecordSummary = Pick<
  RecordRow,
  "id" | "name" | "bytes" | "type" | "status" | "failure" | "pageCount" | "pagesText" | "pagesOcr" | "pagesFlagged" | "createdAt" | "uploadedByName" | "removedAt"
>;

export type FileResult =
  | { ok: true; id: string; uploadUrl: string }
  | { ok: false; message: string; existingId?: string };
export type Done = { ok: true } | { ok: false; message: string };

const Id = z.uuid();
const Filing = z.object({
  name: z.string().trim().min(1).max(300),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().min(1).max(RECORD_MAX_BYTES),
  type: z.enum(RECORD_FILE_TYPES),
});

const NOT_AVAILABLE = "This matter was deleted, or you no longer have access to it.";
const RECORD_GONE = "This record was removed, or you no longer have access to it.";
const NOT_A_RECORD = "Only a PDF, a Word file or a photo up to 200 MB with a name can be added.";
const NOT_YET = "Only PDFs can be added right now. Try this file again in a few minutes.";
const NOT_SET_UP = "Records aren't set up yet on this server.";
const FAILED = "Something went wrong. Try again.";

const summary = (r: RecordRow): RecordSummary => ({
  id: r.id,
  name: r.name,
  bytes: r.bytes,
  type: r.type,
  status: r.status,
  failure: r.failure,
  pageCount: r.pageCount,
  pagesText: r.pagesText,
  pagesOcr: r.pagesOcr,
  pagesFlagged: r.pagesFlagged,
  createdAt: r.createdAt,
  uploadedByName: r.uploadedByName,
  removedAt: r.removedAt,
});

/** The matter's records, newest first, removed ones included. Null when the list couldn't be read. */
export async function listMatterRecords(matterId: string): Promise<RecordSummary[] | null> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(matterId).success) return [];
  try {
    return (await listRecords(db, member, matterId)).map(summary);
  } catch (err) {
    console.error("Couldn't list a matter's records", errorSummary(err));
    return null;
  }
}

/**
 * Files a record on the matter (name, SHA-256 the browser computed, size, what kind of file it is) and returns a signed
 * link to PUT its bytes to. The same file already on the matter is refused with its id, so the page can point to it.
 */
export async function fileMatterRecord(
  matterId: string,
  input: { name: string; sha256: string; bytes: number; type: RecordFileType },
): Promise<FileResult> {
  const { db, member } = await firmContext();
  const parsed = Filing.safeParse(input);
  if (!Id.safeParse(matterId).success) return { ok: false, message: NOT_AVAILABLE };
  if (!parsed.success) return { ok: false, message: NOT_A_RECORD };
  const store = evidenceStore();
  if (!store) return { ok: false, message: NOT_SET_UP };
  try {
    const filed = await fileRecord(db, member, matterId, parsed.data);
    if (filed.outcome === "duplicate") {
      // An upload that never finished (still waiting, never started): sign it again, so adding the file again retries it.
      const existing = await getRecord(db, member, filed.existingId);
      if (existing && existing.status === "queued" && !existing.removedAt)
        return { ok: true, id: existing.id, uploadUrl: await store.signUpload(existing.storagePath) };
      const message =
        existing?.status === "failed"
          ? "This file is already on the matter, and Spector couldn't read it. Remove it and add it again."
          : "This file is already on the matter.";
      return { ok: false, message, existingId: filed.existingId };
    }
    if (filed.outcome === "invalid") return { ok: false, message: NOT_A_RECORD };
    if (filed.outcome === "not_yet") return { ok: false, message: NOT_YET };
    if (filed.outcome === "not_allowed") return { ok: false, message: NOT_AVAILABLE };
    return { ok: true, id: filed.id, uploadUrl: await store.signUpload(filed.storagePath) };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't file a record", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/**
 * After the upload: starts reading the record's pages. Only a queued record the member can read is started, and
 * only once: it is claimed (queued → processing) before the workflow starts, so a second call starts nothing.
 */
export async function startMatterRecord(id: string): Promise<Done> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(id).success) return { ok: false, message: RECORD_GONE };
  try {
    const record = await getRecord(db, member, id);
    if (!record || record.removedAt) return { ok: false, message: RECORD_GONE };
    await refuseIfViewOnly(db, member, record.matterId);
    if (record.status !== "queued" || !(await startRecordProcessing(db, id))) return { ok: true };
    try {
      await start(ingestRecordWorkflow, [{ fileId: id, firmId: member.firmId, memberId: member.userId }]);
    } catch (err) {
      await failRecordProcessing(db, id, "Spector couldn't start reading this record. Remove it and add it again.");
      throw err;
    }
    return { ok: true };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't start reading a record", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/** Removes a record from the matter; it can be restored for 30 days. */
export async function removeMatterRecord(id: string): Promise<Done> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(id).success) return { ok: false, message: RECORD_GONE };
  try {
    return (await removeRecord(db, member, id)) === "ok" ? { ok: true } : { ok: false, message: RECORD_GONE };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't remove a record", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/** Puts a removed record back. Refused after 30 days, or when the same file has been added again since. */
export async function restoreMatterRecord(id: string): Promise<Done> {
  const { db, member } = await firmContext();
  if (!Id.safeParse(id).success) return { ok: false, message: RECORD_GONE };
  try {
    return (await restoreRecord(db, member, id)) === "ok"
      ? { ok: true }
      : { ok: false, message: "This record can't be restored: it was removed more than 30 days ago, or the same file was added again." };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Couldn't restore a record", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

// ───────────────────────────── a page's reading (track D, slice 3) ─────────────────────────────

const PAGE_CHANGED = "This page's text was corrected after you opened it. Reload the page to see the current text.";
const Comparison = z.object({
  pageId: z.uuid(),
  revision: z.number().int().min(1),
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  outcome: z.enum(["matches", "differs"]),
});
const Correction = z.object({
  pageId: z.uuid(),
  revision: z.number().int().min(1),
  text: z.string().max(PAGE_TEXT_MAX),
  reason: z.string().trim().min(1).max(PAGE_CORRECTION_REASON_MAX),
});

const readingDone = (r: PageReadingResult, invalid: string): Done =>
  r === "saved" ? { ok: true } : { ok: false, message: r === "stale" ? PAGE_CHANGED : r === "invalid" ? invalid : RECORD_GONE };

/** Records the member's comparison of a passage (or the whole page) with the page image, for the reading they saw. */
export async function comparePageWithImage(input: z.input<typeof Comparison>): Promise<Done> {
  const { db, member } = await firmContext();
  const parsed = Comparison.safeParse(input);
  if (!parsed.success) return { ok: false, message: FAILED };
  try {
    return readingDone(await compareRecordPage(db, member, parsed.data), "That passage isn't on this page's text.");
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Recording a page comparison failed", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

/** Saves the member's corrected text as the page's next reading. The earlier text is kept. */
export async function correctPageText(input: z.input<typeof Correction>): Promise<Done> {
  const { db, member } = await firmContext();
  const parsed = Correction.safeParse(input);
  if (!parsed.success || !parsed.data.text.trim()) return { ok: false, message: "Enter the page's text and why you're changing it." };
  try {
    return readingDone(await correctRecordPageText(db, member, parsed.data), "Change the text before saving, and say why.");
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Correcting a page's text failed", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}

// ───────────────────────────── the exact passage (track D, slice 6) ─────────────────────────────

const Choice = z.object({
  pageId: z.uuid(),
  revision: z.number().int().min(1),
  quote: z.string().min(1).max(PASSAGE_QUOTE_MAX),
  start: z.number().int().min(0),
  end: z.number().int().min(1),
});

/** Records which of the places a quote's words stand on a page the quote means, for the reading the member saw. */
export async function choosePassage(input: z.input<typeof Choice>): Promise<Done> {
  const { db, member } = await firmContext();
  const parsed = Choice.safeParse(input);
  if (!parsed.success) return { ok: false, message: FAILED };
  try {
    const r = await pickRecordPassage(db, member, parsed.data);
    if (r === "saved") return { ok: true };
    if (r === "stale") return { ok: false, message: PAGE_CHANGED };
    if (r === "not_allowed") return { ok: false, message: RECORD_GONE };
    return { ok: false, message: r === "not_repeated" ? "These words appear only once on this page now, so there is nothing to choose." : "That place isn't on this page's text." };
  } catch (err) {
    const viewed = viewOnlyWords(err);
    if (viewed) return { ok: false, message: viewed };
    console.error("Recording a chosen passage failed", errorSummary(err));
    return { ok: false, message: FAILED };
  }
}
