import { locateOccurrences, printedPage, type CitablePageQuality, type PageQuality, type PageTextSource } from "@spector/core";
import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, isViewOnly, pgCode, pgConstraint, type Actor } from "./errors";
import { refuseIfViewOnly } from "./view-only";

/**
 * A matter's records (track D, slice 1): files the firm received, kept as immutable originals with their text page
 * by page, so every statement Spector writes can point at a page and a passage (PLAN.md §0).
 *
 * Member reads and writes run as the member under row-level security (`can_read_matter`): a walled matter, a
 * missing one and a record on either all answer the same (`[]`, `null` or `"not_allowed"`). Processing (pages,
 * status, summary) and hard deletion are the server's (`asServer`); the database refuses them from a member.
 */

export const RECORD_KINDS = ["clinical", "billing", "other", "unknown"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export type RecordStatus = "queued" | "processing" | "ready" | "failed";
export type { CitablePageQuality, PageQuality, PageTextSource };
/** The pages a quote can be from (`isCitablePage`), for a query. */
export const CITABLE_PAGE = "in ('ok', 'low_confidence', 'typed')";

export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
/** What a record's file can be: a PDF, a Word file, a photo or a scan. It's kept as the firm received it. */
export const RECORD_TYPES = ["application/pdf", WORD_TYPE, "image/jpeg", "image/png", "image/tiff"] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

/** The database's limits. */
export const RECORD_NAME_MAX = 300;
export const RECORD_MAX_BYTES = 200 * 1024 * 1024;
export const RECORD_MAX_PAGES = 3000;

export interface RecordRow {
  id: string;
  matterId: string;
  name: string;
  sha256: string;
  bytes: number;
  type: RecordType;
  storagePath: string;
  kind: RecordKind;
  /** YYYY-MM-DD. */
  receivedOn: string | null;
  documentDate: string | null;
  status: RecordStatus;
  failure: string | null;
  pageCount: number | null;
  pagesText: number | null;
  pagesOcr: number | null;
  pagesFlagged: number | null;
  processedAt: string | null;
  uploadedById: string;
  uploadedByName: string;
  createdAt: string;
  updatedById: string | null;
  updatedAt: string | null;
  removedAt: string | null;
}

export interface RecordPage {
  id: string;
  pageNo: number;
  text: string;
  textSource: PageTextSource;
  quality: PageQuality;
  qualityReason: string | null;
  /** Which reading of the page `text` is: 1 as first read, one more for each correction. */
  textRevision: number;
  rotation: 0 | 90 | 180 | 270;
  /** What the file holds here and the page doesn't show: a Word file's deleted, moved and hidden words, and comments. */
  unshown: string | null;
  duplicateOfPageNo: number | null;
  /** The page of another record this page repeats, when it isn't on the same record. */
  duplicateOfFileId: string | null;
  imagePath: string | null;
}

export type FileRecordResult =
  | { outcome: "filed"; id: string; storagePath: string }
  | { outcome: "duplicate"; existingId: string }
  | { outcome: "invalid" }
  /** This kind of file can't be filed until its migration has run (minutes after the code that asks goes live). */
  | { outcome: "not_yet" }
  | { outcome: "not_allowed" };

export type RecordChange = "ok" | "not_allowed";

const SHA256 = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
const isoOrNull = (v: Date | string | null): string | null => (v === null ? null : iso(v));
const day = (v: Date | string | null): string | null =>
  v === null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

const SELECT_RECORD = `
  select f.id::text as id, f.matter_id::text as "matterId", f.name, f.sha256, f.bytes::bigint as bytes,
         f.content_type as type, f.storage_path as "storagePath", f.kind, f.received_on::text as "receivedOn", f.document_date::text as "documentDate",
         f.status, f.failure, f.page_count as "pageCount", f.pages_text as "pagesText", f.pages_ocr as "pagesOcr",
         f.pages_flagged as "pagesFlagged", f.processed_at as "processedAt", f.uploaded_by::text as "uploadedById",
         coalesce(p.display_name, '') as "uploadedByName", f.created_at as "createdAt", f.updated_by::text as "updatedById",
         f.updated_at as "updatedAt", f.removed_at as "removedAt"
  from public.evidence_files f
  left join public.profiles p on p.id = f.uploaded_by`;

type RawRecord = Omit<RecordRow, "bytes" | "createdAt" | "updatedAt" | "removedAt" | "processedAt"> & {
  bytes: number | string | bigint;
  createdAt: Date | string;
  updatedAt: Date | string | null;
  removedAt: Date | string | null;
  processedAt: Date | string | null;
};

const toRecord = (r: RawRecord): RecordRow => ({
  ...r,
  bytes: Number(r.bytes),
  receivedOn: day(r.receivedOn),
  documentDate: day(r.documentDate),
  createdAt: iso(r.createdAt),
  updatedAt: isoOrNull(r.updatedAt),
  removedAt: isoOrNull(r.removedAt),
  processedAt: isoOrNull(r.processedAt),
});

/**
 * A walled or missing matter (the trigger's error), a deleted one, or a row-level security refusal. Not a matter they
 * can look at: that one isn't missing, and the error goes on with the database's words for it.
 */
const refused = (err: unknown) => {
  const code = pgCode(err);
  if (isViewOnly(err)) return false;
  return code === "23503" || code === "23514" || isRlsRefusal(err);
};

// ───────────────────────────── member reads ─────────────────────────────

/** The matter's records, newest first, removed ones included (with `removedAt`). Empty when walled or missing. */
export async function listRecords(db: SpectorDb, m: Actor, matterId: string): Promise<RecordRow[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawRecord>(`${SELECT_RECORD} where f.matter_id = $1 and f.workspace_id = $2 order by f.created_at desc, f.id`, [
      matterId,
      m.firmId,
    ]),
  );
  return r.rows.map(toRecord);
}

/** One record, or null when the member can't read it. */
export async function getRecord(db: SpectorDb, m: Actor, id: string): Promise<RecordRow | null> {
  if (!isUuid(id)) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawRecord>(`${SELECT_RECORD} where f.id = $1 and f.workspace_id = $2`, [id, m.firmId]),
  );
  return r.rows[0] ? toRecord(r.rows[0]) : null;
}

/** A record's pages in order. Empty when the member can't read it or it hasn't been processed. */
export async function listRecordPages(db: SpectorDb, m: Actor, fileId: string): Promise<RecordPage[]> {
  if (!isUuid(fileId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RecordPage>(
      `select p.id::text as id, p.page_no as "pageNo", p.text, p.text_source as "textSource", p.quality,
              p.quality_reason as "qualityReason", p.text_revision as "textRevision", p.rotation,
              to_jsonb(p) ->> 'unshown' as unshown, -- the column arrives just after the code that reads it
              case when d.file_id = p.file_id then d.page_no end as "duplicateOfPageNo",
              case when d.file_id <> p.file_id then d.file_id::text end as "duplicateOfFileId",
              p.image_path as "imagePath"
       from public.evidence_pages p
       left join public.evidence_pages d on d.id = p.duplicate_of
       where p.file_id = $1 and p.workspace_id = $2
       order by p.page_no`,
      [fileId, m.firmId],
    ),
  );
  return r.rows;
}

/** A record with pages to quote from, as somebody picks one to link a passage from. */
export interface QuotableRecord {
  id: string;
  name: string;
}

/** The matter's records that have a page with text of its own, newest first; removed ones left out. Empty when walled or missing. */
export async function listQuotableRecords(db: SpectorDb, m: Actor, matterId: string): Promise<QuotableRecord[]> {
  if (!isUuid(matterId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<QuotableRecord>(
      `select f.id::text as id, f.name from public.evidence_files f
       where f.matter_id = $1 and f.workspace_id = $2 and f.removed_at is null
         and exists (select 1 from public.evidence_pages p where p.file_id = f.id and p.quality ${CITABLE_PAGE})
       order by f.created_at desc, f.id`,
      [matterId, m.firmId],
    ),
  );
  return r.rows;
}

/** A page to quote from: its place in the file and what's said beside it. Its text is read when it's picked. */
export interface QuotablePage {
  id: string;
  pageNo: number;
  printedPage: string | null;
  typed: boolean;
}

/** The pages of a record that have text of their own, in order. Empty when the member can't read it, or it was removed. */
export async function listQuotablePages(db: SpectorDb, m: Actor, fileId: string): Promise<QuotablePage[]> {
  if (!isUuid(fileId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<QuotablePage>(
      `select p.id::text as id, p.page_no as "pageNo", ${PRINTED_PAGE} as "printedPage", p.quality = 'typed' as typed
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.file_id = $1 and p.workspace_id = $2 and p.quality ${CITABLE_PAGE}
       order by p.page_no`,
      [fileId, m.firmId],
    ),
  );
  return r.rows;
}

/** A page's printed number in a query with `evidence_pages p`. The column arrives just after the code that reads it. */
export const PRINTED_PAGE = `to_jsonb(p) ->> 'printed_page'`;

/** One page's text as it stands, how it was read, and the number printed on it when it's known. */
export type PageAsRead = Pick<RecordPage, "id" | "text" | "textSource"> & { printedPage: string | null };

/** Null when the member can't read the page, or its record was removed. */
export async function recordPageText(db: SpectorDb, m: Actor, fileId: string, pageNo: number): Promise<PageAsRead | null> {
  if (!isUuid(fileId) || !Number.isInteger(pageNo)) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<PageAsRead>(
      `select p.id::text as id, p.text, p.text_source as "textSource", ${PRINTED_PAGE} as "printedPage"
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.file_id = $1 and p.page_no = $2 and p.workspace_id = $3`,
      [fileId, pageNo, m.firmId],
    ),
  );
  return r.rows[0] ?? null;
}

// ───────────────────────────── member writes ─────────────────────────────

/**
 * Files a record on a matter before its bytes are uploaded. The database picks the storage path; the server
 * signs an upload to it, and processing checks the uploaded bytes against `sha256` before reading a page.
 * `type` is the kind of file it is; a PDF, when it isn't said.
 */
export async function fileRecord(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  input: { name: string; sha256: string; bytes: number; type?: RecordType },
): Promise<FileRecordResult> {
  const name = input.name.trim();
  const type = input.type ?? "application/pdf";
  if (
    !name ||
    name.length > RECORD_NAME_MAX ||
    !RECORD_TYPES.includes(type) ||
    !SHA256.test(input.sha256) ||
    !Number.isInteger(input.bytes) ||
    input.bytes < 1 ||
    input.bytes > RECORD_MAX_BYTES
  ) {
    return { outcome: "invalid" };
  }
  if (!isUuid(matterId)) return { outcome: "not_allowed" };
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query<{ id: string; storagePath: string }>(
        `insert into public.evidence_files (matter_id, name, sha256, bytes, content_type, storage_path, uploaded_by)
         select $1, $2, $3, $4, $7, '', $5
         where exists (select 1 from public.matters where id = $1 and workspace_id = $6)
         returning id::text as id, storage_path as "storagePath"`,
        [matterId, name, input.sha256, input.bytes, m.userId, m.firmId, type],
      ),
    );
    const row = r.rows[0];
    return row ? { outcome: "filed", id: row.id, storagePath: row.storagePath } : { outcome: "not_allowed" };
  } catch (err) {
    if (pgCode(err) === "23505") {
      const existing = await db.asMember(m.userId, (q) =>
        q.query<{ id: string }>(
          `select id::text as id from public.evidence_files where matter_id = $1 and sha256 = $2 and removed_at is null`,
          [matterId, input.sha256],
        ),
      );
      if (existing.rows[0]) return { outcome: "duplicate", existingId: existing.rows[0].id };
      return { outcome: "not_allowed" };
    }
    if (pgConstraint(err) === "evidence_files_content_type_check") return { outcome: "not_yet" };
    if (refused(err)) return { outcome: "not_allowed" };
    throw err;
  }
}

/** Corrects a record's name, kind or dates (assistant authority; audited). Omitted fields stay as they are. */
export async function updateRecordDetails(
  db: SpectorDb,
  m: Actor,
  id: string,
  input: { name?: string; kind?: RecordKind; receivedOn?: string | null; documentDate?: string | null },
): Promise<RecordChange | "invalid"> {
  if (!isUuid(id)) return "not_allowed";
  const name = input.name?.trim();
  if (input.name !== undefined && (!name || name.length > RECORD_NAME_MAX)) return "invalid";
  if (input.kind !== undefined && !RECORD_KINDS.includes(input.kind)) return "invalid";
  for (const d of [input.receivedOn, input.documentDate]) if (d && !DAY.test(d)) return "invalid";
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query(
        `update public.evidence_files
         set name = coalesce($2, name), kind = coalesce($3, kind),
             received_on = case when $4::boolean then $5::date else received_on end,
             document_date = case when $6::boolean then $7::date else document_date end
         where id = $1 and workspace_id = $8 and removed_at is null`,
        [
          id,
          name ?? null,
          input.kind ?? null,
          input.receivedOn !== undefined,
          input.receivedOn ?? null,
          input.documentDate !== undefined,
          input.documentDate ?? null,
          m.firmId,
        ],
      ),
    );
    return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
  } catch (err) {
    if (refused(err)) return "not_allowed";
    throw err;
  }
}

/** Removes a record (soft; it can be restored for 30 days). */
export async function removeRecord(db: SpectorDb, m: Actor, id: string): Promise<RecordChange> {
  if (!isUuid(id)) return "not_allowed";
  const r = await db.asMember(m.userId, (q) =>
    q.query(`update public.evidence_files set removed_at = now() where id = $1 and workspace_id = $2 and removed_at is null`, [
      id,
      m.firmId,
    ]),
  );
  return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
}

/** Restores a removed record. Refused after 30 days, or when the same file has been filed again since. */
export async function restoreRecord(db: SpectorDb, m: Actor, id: string): Promise<RecordChange> {
  if (!isUuid(id)) return "not_allowed";
  try {
    const r = await db.asMember(m.userId, (q) =>
      q.query(`update public.evidence_files set removed_at = null where id = $1 and workspace_id = $2 and removed_at is not null`, [
        id,
        m.firmId,
      ]),
    );
    return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
  } catch (err) {
    if (refused(err) || pgCode(err) === "23505") return "not_allowed";
    throw err;
  }
}

// ───────────────────────────── server: processing ─────────────────────────────

export interface RecordToProcess {
  id: string;
  workspaceId: string;
  matterId: string;
  sha256: string;
  bytes: number;
  type: RecordType;
  storagePath: string;
}

/** Claims a queued record for processing. Null when it is missing, removed or not queued (already claimed). */
export async function startRecordProcessing(db: SpectorDb, id: string): Promise<RecordToProcess | null> {
  if (!isUuid(id)) return null;
  const r = await db.asServer((q) =>
    q.query<Omit<RecordToProcess, "bytes"> & { bytes: number | string }>(
      `update public.evidence_files set status = 'processing', failure = null
       where id = $1 and status = 'queued' and removed_at is null
       returning id::text as id, workspace_id::text as "workspaceId", matter_id::text as "matterId", sha256,
                 bytes::bigint as bytes, content_type as type, storage_path as "storagePath"`,
      [id],
    ),
  );
  const row = r.rows[0];
  return row ? { ...row, bytes: Number(row.bytes) } : null;
}

export interface PageToWrite {
  pageNo: number;
  text: string;
  textSource: PageTextSource;
  quality: PageQuality;
  qualityReason?: string;
  /** What the file holds here and the page doesn't show, kept apart from what the page says. */
  unshown?: string;
  rotation?: 0 | 90 | 180 | 270;
  /** 16 hex characters: a perceptual hash of the page image, for duplicate detection. */
  imageHash?: string;
  /** A page of the same record this page repeats. */
  duplicateOfPage?: number;
  /** A page of another record on the same matter this page repeats. */
  duplicateOfPageId?: string;
  imagePath?: string;
  /** The number printed on the page. What isn't one is left out. */
  printedPage?: string | null;
}

/** Writes a batch of a record's pages, once. A page already written is refused (the batch rolls back). */
export async function writeRecordPages(db: SpectorDb, fileId: string, pages: PageToWrite[]): Promise<void> {
  if (!isUuid(fileId) || pages.length === 0) return;
  const numbered = pages.map((p) => ({ ...p, printedPage: printedPage(p.printedPage) }));
  try {
    await insertPages(db, fileId, numbered);
  } catch (err) {
    // The column arrives just after the code that writes it. Until then a page is kept without its number, and gets it
    // when somebody opens it (`keepPrintedPage`).
    if (pgCode(err) !== "42703" || !numbered.some((p) => p.printedPage)) throw err;
    await insertPages(db, fileId, numbered.map((p) => ({ ...p, printedPage: null })));
  }
}

async function insertPages(db: SpectorDb, fileId: string, pages: PageToWrite[]): Promise<void> {
  await db.asServer(async (q) => {
    for (const p of [...pages].sort((a, b) => a.pageNo - b.pageNo)) {
      const more = [...(p.unshown ? [["unshown", p.unshown]] : []), ...(p.printedPage ? [["printed_page", p.printedPage]] : [])];
      await q.query(
        `insert into public.evidence_pages
           (file_id, workspace_id, matter_id, page_no, text, text_source, quality, quality_reason, rotation, image_hash, image_path, duplicate_of${more.map(([column]) => `, ${column}`).join("")})
         select $1, f.workspace_id, f.matter_id, $2, $3, $4, $5, $6, $7, $8, $9,
                 coalesce($10::uuid, (select d.id from public.evidence_pages d where d.file_id = $1 and d.page_no = $11))${more.map((_, i) => `, $${12 + i}`).join("")}
         from public.evidence_files f where f.id = $1`,
        [
          fileId,
          p.pageNo,
          p.text,
          p.textSource,
          p.quality,
          p.qualityReason ?? null,
          p.rotation ?? 0,
          p.imageHash ?? null,
          p.imagePath ?? null,
          p.duplicateOfPageId ?? null,
          p.duplicateOfPage ?? null,
          ...more.map(([, value]) => value),
        ],
      );
    }
  });
}

/**
 * Keeps the number printed on a page that was read before there was a place for it. Once: a page that has one keeps it.
 * True when it was kept. It isn't a new reading of the page, so nothing that cites the page changes with it.
 */
export async function keepPrintedPage(db: SpectorDb, pageId: string, said: string | null): Promise<boolean> {
  const number = printedPage(said);
  if (!number || !isUuid(pageId)) return false;
  const r = await db.asServer((q) => q.query<{ kept: boolean }>("select private.keep_printed_page($1, $2) as kept", [pageId, number]));
  return r.rows[0]?.kept === true;
}

/**
 * Marks a record ready and records its quality summary, counted from its pages. `note` is what a second reading of a
 * record that was already read couldn't do: its other pages can still be used, so it isn't failed.
 */
export async function finishRecordProcessing(db: SpectorDb, id: string, note: string | null = null): Promise<void> {
  await db.asServer((q) =>
    q.query(
      `update public.evidence_files f
       set status = 'ready', failure = left($2, 500), processed_at = now(),
           page_count = s.total, pages_text = s.layer, pages_ocr = s.ocr, pages_flagged = s.flagged
       from (
         select count(*)::int as total,
                count(*) filter (where quality = 'ok' and text_source = 'layer')::int as layer,
                count(*) filter (where quality = 'ok' and text_source = 'ocr')::int as ocr,
                count(*) filter (where quality <> 'ok')::int as flagged
         from public.evidence_pages where file_id = $1
       ) s
       where f.id = $1 and f.status = 'processing'`,
      [id, note?.trim() || null],
    ),
  );
}

/** Marks a record failed with a reason a person can read. */
export async function failRecordProcessing(db: SpectorDb, id: string, reason: string): Promise<void> {
  await db.asServer((q) =>
    q.query(`update public.evidence_files set status = 'failed', failure = left($2, 500), processed_at = now()
             where id = $1 and status in ('queued', 'processing')`, [
      id,
      reason.trim() || "Processing failed",
    ]),
  );
}

/**
 * Hard-deletes a record and its pages (matter closure). Returns the storage paths of its original and page images,
 * for the caller to delete from storage. The database writes the audit line.
 */
export async function deleteRecordForClosure(db: SpectorDb, id: string): Promise<string[]> {
  if (!isUuid(id)) return [];
  return db.asServer(async (q) => {
    const images = await q.query<{ path: string }>(
      `select image_path as path from public.evidence_pages where file_id = $1 and image_path is not null order by page_no`,
      [id],
    );
    const r = await q.query<{ path: string }>(
      `delete from public.evidence_files where id = $1 returning storage_path as path`,
      [id],
    );
    if (!r.rows[0]) return [];
    return [r.rows[0].path, ...images.rows.map((x) => x.path)];
  });
}

/**
 * Claims a queued record for processing, or resumes one already processing (a crashed or retried run). One that was
 * removed is read too: nothing would start it again once it's put back. Null when it is missing, ready or failed.
 */
export async function claimRecordProcessing(db: SpectorDb, id: string): Promise<RecordToProcess | null> {
  if (!isUuid(id)) return null;
  const r = await db.asServer((q) =>
    q.query<Omit<RecordToProcess, "bytes"> & { bytes: number | string }>(
      `update public.evidence_files set status = 'processing', failure = null
       where id = $1 and status in ('queued', 'processing')
       returning id::text as id, workspace_id::text as "workspaceId", matter_id::text as "matterId", sha256,
                 bytes::bigint as bytes, content_type as type, storage_path as "storagePath"`,
      [id],
    ),
  );
  const row = r.rows[0];
  return row ? { ...row, bytes: Number(row.bytes) } : null;
}

/** What a second reading is for: the rest of a record that failed, or the pages of a ready one that were left unread. */
export type SecondReading = "record" | "pages";

/**
 * Claims a record for a second reading that `m` asked for, who can work on its matter (the caller checked). One that
 * failed, or a ready one with pages left unread for `unreadBecause`. Null when it's neither, or somebody else's asking
 * claimed it first. The audit log says who asked, once for the record however many pages that is.
 */
export async function retryRecordProcessing(db: SpectorDb, m: Actor, id: string, unreadBecause: string): Promise<SecondReading | null> {
  if (!isUuid(id)) return null;
  return db.asServer(async (q) => {
    const r = await q.query<{ was: "failed" | "ready"; name: string; matterId: string }>(
      `with was as (
         select id, status from public.evidence_files where id = $1 and workspace_id = $2 and removed_at is null for update
       )
       update public.evidence_files f set status = 'processing', failure = null
       from was
       where f.id = was.id and (was.status = 'failed' or (was.status = 'ready' and exists (
         select 1 from public.evidence_pages p where p.file_id = f.id and p.quality = 'unreadable' and p.text = '' and p.quality_reason = $3)))
       returning was.status as was, f.name, f.matter_id::text as "matterId"`,
      [id, m.firmId, unreadBecause],
    );
    const row = r.rows[0];
    if (!row) return null;
    await q.query("select private.audit($1::uuid, 'evidence.read_again', $2, 'evidence_file', $3, '{}'::jsonb, $4::uuid, p_matter => $5::uuid)", [
      m.firmId,
      row.was === "failed" ? `Had the record ${row.name} read again` : `Had the unread pages of the record ${row.name} read`,
      id,
      m.userId,
      row.matterId,
    ]);
    return row.was === "failed" ? "record" : "pages";
  });
}

export interface UnreadPage {
  pageNo: number;
  /** The revision it's unread at: a page read or changed since isn't read over. */
  revision: number;
}

/** A record's pages left unread for `because`, after page `after`, in order. None once the record is removed. */
export async function unreadRecordPages(db: SpectorDb, fileId: string, because: string, after = 0, limit = 50): Promise<UnreadPage[]> {
  if (!isUuid(fileId)) return [];
  const r = await db.asServer((q) =>
    q.query<UnreadPage>(
      `select p.page_no as "pageNo", p.text_revision as revision
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.file_id = $1 and p.quality = 'unreadable' and p.text = '' and p.quality_reason = $2 and p.page_no > $3
       order by p.page_no limit $4`,
      [fileId, because, after, limit],
    ),
  );
  return r.rows;
}

/** How many pages of each of a matter's records were left unread for `because`, as the member. A record with none isn't there. */
export async function unreadPageCounts(db: SpectorDb, m: Actor, matterId: string, because: string): Promise<Map<string, number>> {
  if (!isUuid(matterId)) return new Map();
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ fileId: string; n: number }>(
      `select file_id::text as "fileId", count(*)::int as n from public.evidence_pages
       where matter_id = $1 and workspace_id = $2 and quality = 'unreadable' and text = '' and quality_reason = $3
       group by file_id`,
      [matterId, m.firmId, because],
    ),
  );
  return new Map(r.rows.map((x) => [x.fileId, x.n]));
}

/** `stale`: it has been read since. */
export type UnreadPageResult = "saved" | "stale" | "invalid" | "not_found";

/**
 * Gives a page that was left unread what a later reading found, as its next revision, asked for by `memberId`. That it
 * was unread, and why, stays in the page's history. A page that has text is never read over.
 */
export async function readUnreadPage(db: SpectorDb, memberId: string, fileId: string, revision: number, page: Pick<PageToWrite, "pageNo" | "text" | "textSource" | "quality" | "qualityReason">): Promise<UnreadPageResult> {
  if (!isUuid(fileId) || !isUuid(memberId)) return "not_found";
  const r = await db.asServer((q) =>
    q.query<{ result: UnreadPageResult }>(
      `select private.read_unread_page(p.id, $3, $4::uuid, $5, $6, $7, $8) as result from public.evidence_pages p where p.file_id = $1 and p.page_no = $2`,
      [fileId, page.pageNo, revision, memberId, page.text, page.textSource, page.quality, page.qualityReason ?? null],
    ),
  );
  return r.rows[0]?.result ?? "not_found";
}

/** The highest page number written for a record: where a resumed run starts again. 0 when none. */
export async function highestRecordPage(db: SpectorDb, fileId: string): Promise<number> {
  if (!isUuid(fileId)) return 0;
  const r = await db.asServer((q) =>
    q.query<{ n: number | null }>(`select max(page_no)::int as n from public.evidence_pages where file_id = $1`, [fileId]),
  );
  return r.rows[0]?.n ?? 0;
}

export interface KnownRecordPage {
  pageId: string;
  fileId: string;
  fileName: string;
  pageNo: number;
  imageHash: string;
  text: string;
}

/** Pages already stored on a matter's live records with any of these image hashes (duplicate candidates). */
export async function knownRecordPages(db: SpectorDb, matterId: string, hashes: string[]): Promise<KnownRecordPage[]> {
  const wanted = hashes.filter((h) => /^[0-9a-f]{16}$/.test(h));
  if (!isUuid(matterId) || wanted.length === 0) return [];
  const r = await db.asServer((q) =>
    q.query<KnownRecordPage>(
      `select p.id::text as "pageId", p.file_id::text as "fileId", f.name as "fileName", p.page_no as "pageNo",
              p.image_hash as "imageHash", p.text
       from public.evidence_pages p
       join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.matter_id = $1 and p.image_hash = any($2::text[]) and p.quality <> 'duplicate'
       order by f.created_at, p.page_no`,
      [matterId, wanted],
    ),
  );
  return r.rows;
}

// ───────────────────────────── member: search (slice 2) ─────────────────────────────

/** A record page that matches a search, with its whole text, so a quote can be placed at exact offsets. */
export interface RecordPageHit {
  pageId: string;
  fileId: string;
  fileName: string;
  pageNo: number;
  quality: CitablePageQuality;
  /** The reading `text` is, so a quote's offsets say which text they are in. */
  revision: number;
  /** The number printed on the page, when it's known. */
  printedPage: string | null;
  text: string;
  score: number;
}

/**
 * `about` as an OR of its English lexemes, so a few right words match without every word; null when none. It's read as
 * a page's words are (small letters, no accents, every mark a space), with common words left out.
 */
const PAGE_QUERY = `nullif(replace(plainto_tsquery('english', regexp_replace(private.fold(normalize($3, NFKC)), '[^[:alnum:]]|[ʻʼ]', ' ', 'g'))::text, ' & ', ' | '), '')::tsquery`;
/** What a word counts for, by its weight (D, C, B, A): less where the page prints it another way (private.all_words). */
const PAGE_RANK = `ts_rank('{0.1,0.01,0.01,0.1}', p.search, ${PAGE_QUERY})`;

/**
 * The matter's record pages that best match `about`, best first. Only pages a person could rely on are found:
 * read (or flagged for review) or typed in by a person, on a ready record that isn't removed; never a blank, unreadable or repeated page.
 * Empty when the member can't read the matter, or nothing matches.
 */
export async function searchRecordPages(db: SpectorDb, m: Actor, matterId: string, about: string, limit = 8): Promise<RecordPageHit[]> {
  if (!isUuid(matterId) || !about.trim()) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RecordPageHit>(
      `select p.id::text as "pageId", f.id::text as "fileId", f.name as "fileName", p.page_no as "pageNo", p.quality, p.text_revision as revision, p.text,
              (select to_jsonb(n) ->> 'printed_page' from public.evidence_pages n where n.id = p.id) as "printedPage",
              ${PAGE_RANK}::float8 as score
       from public.evidence_pages p
       join public.evidence_files f on f.id = p.file_id
       where p.matter_id = $1 and p.workspace_id = $2 and f.removed_at is null and f.status = 'ready'
         and p.quality ${CITABLE_PAGE} and p.search @@ ${PAGE_QUERY}
       order by score desc, f.created_at, p.page_no
       limit $4`,
      [matterId, m.firmId, about, Math.max(1, Math.min(limit, 20))],
    ),
  );
  return r.rows;
}

// ───────────────────────────── member: a page's reading (slice 3) ─────────────────────────────

export type PageComparisonOutcome = "matches" | "differs";
/** `stale`: the page's text was corrected after the person opened it. `not_allowed`: walled, missing or removed. */
export type PageReadingResult = "saved" | "stale" | "invalid" | "not_allowed";

const READING_RESULT: Record<string, PageReadingResult> = { saved: "saved", stale: "stale", invalid: "invalid", not_found: "not_allowed" };

const wholeNumber = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2_000_000;

/**
 * Records a person's comparison of a passage with the page image, against the reading and span they looked at. It
 * holds for that reading only: a later correction starts the page with none.
 */
export async function compareRecordPage(
  db: SpectorDb,
  m: Actor,
  input: { pageId: string; revision: number; start: number; end: number; outcome: PageComparisonOutcome },
): Promise<PageReadingResult> {
  if (!isUuid(input.pageId)) return "not_allowed";
  if (![input.revision, input.start, input.end].every(wholeNumber) || (input.outcome !== "matches" && input.outcome !== "differs")) return "invalid";
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ result: string }>(`select public.compare_record_page($1, $2, $3, $4, $5) as result`, [
      input.pageId,
      input.revision,
      input.start,
      input.end,
      input.outcome,
    ]),
  );
  return READING_RESULT[r.rows[0]?.result ?? ""] ?? "not_allowed";
}

/** The longest reason a correction keeps. */
export const PAGE_CORRECTION_REASON_MAX = 300;
export const PAGE_TEXT_MAX = 200_000;

/**
 * Corrects a page's text as a new reading. The reading it replaces is kept, and of two people correcting the same
 * reading, the second gets `stale` and nothing of theirs is saved.
 */
export async function correctRecordPageText(
  db: SpectorDb,
  m: Actor,
  input: { pageId: string; revision: number; text: string; reason: string },
): Promise<PageReadingResult> {
  if (!isUuid(input.pageId)) return "not_allowed";
  const reason = input.reason.trim();
  if (!wholeNumber(input.revision) || !input.text.trim() || input.text.length > PAGE_TEXT_MAX || !reason || reason.length > PAGE_CORRECTION_REASON_MAX) {
    return "invalid";
  }
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ result: string }>(`select public.correct_record_page_text($1, $2, $3, $4) as result`, [input.pageId, input.revision, input.text, reason]),
  );
  return READING_RESULT[r.rows[0]?.result ?? ""] ?? "not_allowed";
}

/**
 * Types in what a page says that nobody could read. The page is marked as typed by a person for good, and its history
 * keeps who did it and when. `stale`: it has been read, or typed in by somebody else, since the person opened it.
 */
export async function typeInRecordPage(db: SpectorDb, m: Actor, input: { pageId: string; revision: number; text: string }): Promise<PageReadingResult> {
  if (!isUuid(input.pageId)) return "not_allowed";
  if (!wholeNumber(input.revision) || !input.text.trim() || input.text.length > PAGE_TEXT_MAX) return "invalid";
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ result: string }>(`select public.type_in_record_page($1, $2, $3) as result`, [input.pageId, input.revision, input.text]),
  );
  return READING_RESULT[r.rows[0]?.result ?? ""] ?? "not_allowed";
}

export interface PageComparison {
  pageNo: number;
  revision: number;
  start: number;
  end: number;
  outcome: PageComparisonOutcome;
  byName: string;
  /** ISO time. */
  at: string;
}

type RawComparison = Omit<PageComparison, "at"> & { at: Date | string };

/** The comparisons made of a record's pages in their current reading, newest first. Empty when the member can't read it. */
export async function listPageComparisons(db: SpectorDb, m: Actor, fileId: string): Promise<PageComparison[]> {
  if (!isUuid(fileId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RawComparison>(
      `select p.page_no as "pageNo", c.revision, c.span_start as start, c.span_end as "end", c.outcome,
              coalesce(pr.display_name, '') as "byName", c.compared_at as at
       from public.evidence_page_comparisons c
       join public.evidence_pages p on p.id = c.page_id and p.text_revision = c.revision
       left join public.profiles pr on pr.id = c.compared_by
       where p.file_id = $1 and c.workspace_id = $2
       order by c.compared_at desc, c.id`,
      [fileId, m.firmId],
    ),
  );
  return r.rows.map((c) => ({ ...c, at: iso(c.at) }));
}

export interface PageCorrection {
  pageNo: number;
  /** The reading that was replaced. */
  revision: number;
  /** The text that reading had, kept as it was. Empty for a page that hadn't been read: this was its first reading. */
  text: string;
  /** A person typed in what the page says, where nobody could read it: not a correction, nor a reading of Spector's. */
  typed: boolean;
  /** Why it was corrected; or, for a page that hadn't been read, why not. */
  reason: string;
  byName: string;
  at: string;
}

/** The corrections made to a record's pages, newest first: who replaced which reading, and why. */
export async function listPageCorrections(db: SpectorDb, m: Actor, fileId: string): Promise<PageCorrection[]> {
  if (!isUuid(fileId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<Omit<PageCorrection, "at"> & { at: Date | string }>(
      `select p.page_no as "pageNo", t.revision, t.text, t.replaced_reason as reason,
              p.quality = 'typed' and t.revision = max(t.revision) filter (where t.text = '') over (partition by t.page_id) as typed,
              coalesce(pr.display_name, '') as "byName", t.replaced_at as at
       from public.evidence_page_texts t
       join public.evidence_pages p on p.id = t.page_id
       left join public.profiles pr on pr.id = t.replaced_by
       where p.file_id = $1 and t.workspace_id = $2
       order by t.replaced_at desc, t.revision desc`,
      [fileId, m.firmId],
    ),
  );
  return r.rows.map((c) => ({ ...c, at: iso(c.at) }));
}

/** A page as it reads now, for the quotes that stand on it: its reading, and what people found against its image. */
export interface PageReadingNow {
  fileId: string;
  pageNo: number;
  quality: PageQuality;
  revision: number;
  /** The number printed on the page, when it's known. */
  printedPage: string | null;
  /** Comparisons of the current reading, newest first. */
  comparisons: { start: number; end: number; outcome: PageComparisonOutcome }[];
}

/** The most pages one lookup reads. */
export const PAGE_READINGS_MAX = 200;

/**
 * How the pages some quotes stand on read now, keyed `fileId:pageNo`. Only pages the member can read on records
 * that aren't removed are returned: a walled, removed or missing page is simply absent, the same for each.
 */
export async function pageReadings(
  db: SpectorDb,
  m: Actor,
  pages: readonly { fileId: string; pageNo: number }[],
): Promise<Map<string, PageReadingNow>> {
  const wanted = [...new Map(pages.filter((p) => isUuid(p.fileId) && Number.isInteger(p.pageNo) && p.pageNo > 0).map((p) => [`${p.fileId}:${p.pageNo}`, p])).values()].slice(0, PAGE_READINGS_MAX);
  const out = new Map<string, PageReadingNow>();
  if (wanted.length === 0) return out;
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ fileId: string; pageNo: number; quality: PageQuality; revision: number; printedPage: string | null; start: number | null; end: number | null; outcome: PageComparisonOutcome | null }>(
      `select p.file_id::text as "fileId", p.page_no as "pageNo", p.quality, p.text_revision as revision, ${PRINTED_PAGE} as "printedPage",
              c.span_start as start, c.span_end as "end", c.outcome
       from unnest($1::uuid[], $2::int[]) as w(file_id, page_no)
       join public.evidence_pages p on p.file_id = w.file_id and p.page_no = w.page_no
       join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       left join public.evidence_page_comparisons c on c.page_id = p.id and c.revision = p.text_revision
       where p.workspace_id = $3
       order by c.compared_at desc nulls last, c.id`,
      [wanted.map((p) => p.fileId), wanted.map((p) => p.pageNo), m.firmId],
    ),
  );
  for (const row of r.rows) {
    const key = `${row.fileId}:${row.pageNo}`;
    const page = out.get(key) ?? { fileId: row.fileId, pageNo: row.pageNo, quality: row.quality, revision: row.revision, printedPage: row.printedPage, comparisons: [] };
    if (row.outcome !== null && row.start !== null && row.end !== null) page.comparisons.push({ start: row.start, end: row.end, outcome: row.outcome });
    out.set(key, page);
  }
  return out;
}

// ───────────────────────────── the exact passage (D, Slice 6) ─────────────────────────────

/** The longest quote a chosen passage keeps. */
export const PASSAGE_QUOTE_MAX = 4000;

export type PickPassageResult = "saved" | "stale" | "invalid" | "not_repeated" | "not_allowed";

/**
 * Records which of several places on a page a quote means, when the same words stand there more than once. The
 * page is read as the member, so the matter's wall decides (a walled, removed or missing page is `not_allowed`,
 * the same for each). The place must be one where the quote really stands in the page's current reading, and the
 * quote kept is the page's own text at those offsets, compared here, in the app's own counting.
 */
export async function pickRecordPassage(
  db: SpectorDb,
  m: Actor,
  input: { pageId: string; revision: number; quote: string; start: number; end: number },
): Promise<PickPassageResult> {
  if (!isUuid(input.pageId)) return "not_allowed";
  if (![input.revision, input.start, input.end].every(wholeNumber) || input.end <= input.start || !input.quote.trim() || input.quote.length > PASSAGE_QUOTE_MAX) return "invalid";
  const seen = await db.asMember(m.userId, (q) =>
    q.query<{ text: string; revision: number; matterId: string }>(
      `select p.text, p.text_revision as revision, p.matter_id::text as "matterId"
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.id = $1 and p.workspace_id = $2 and p.quality ${CITABLE_PAGE}`,
      [input.pageId, m.firmId],
    ),
  );
  const page = seen.rows[0];
  if (!page) return "not_allowed";
  await refuseIfViewOnly(db, m, page.matterId);
  if (page.revision !== input.revision) return "stale";
  const places = locateOccurrences(page.text, input.quote);
  if (!places.some((p) => p.start === input.start && p.end === input.end)) return "invalid";
  if (places.length < 2) return "not_repeated";
  // The page's own words at that place, which may be longer than the quote as given (runs of spaces).
  if (input.end - input.start > PASSAGE_QUOTE_MAX) return "invalid";
  try {
    await db.asServer((q) =>
      q.query(
        `insert into public.evidence_spans (page_id, workspace_id, matter_id, file_id, page_no, revision, span_start, span_end, quote, picked_by)
         select p.id, p.workspace_id, p.matter_id, p.file_id, p.page_no, $2, $3, $4, $5, $6 from public.evidence_pages p where p.id = $1`,
        [input.pageId, input.revision, input.start, input.end, page.text.slice(input.start, input.end), m.userId],
      ),
    );
  } catch (err) {
    // The page was corrected, or the record removed, between the read and the write.
    if (pgCode(err) === "23514") return "stale";
    if (pgCode(err) === "23503") return "not_allowed";
    throw err;
  }
  return "saved";
}

/** A quote's place on a page, as an answer stored it. */
export interface PassageAsked {
  fileId: string;
  pageNo: number;
  start: number;
  end: number;
}

/** A quote whose words stand more than once on its page: every place, and the one a member chose (null while nobody has). */
export interface PassageRepeat extends PassageAsked {
  revision: number;
  places: { start: number; end: number }[];
  picked: { start: number; end: number; byName: string; at: string } | null;
}

/**
 * Of the places asked about, those whose words stand more than once on the page as it reads now, keyed
 * `fileId:pageNo`. Read as the member: a page they can't read is simply absent. A place that isn't one of the
 * quote's own places in the current text (the page was corrected since) is left out; the reading's revision
 * already says that quote is stale.
 */
export async function passageRepeats(db: SpectorDb, m: Actor, asked: readonly PassageAsked[]): Promise<Map<string, PassageRepeat[]>> {
  const out = new Map<string, PassageRepeat[]>();
  const spans = asked.filter((a) => isUuid(a.fileId) && Number.isInteger(a.pageNo) && a.pageNo > 0 && wholeNumber(a.start) && wholeNumber(a.end) && a.end > a.start);
  const pages = [...new Map(spans.map((a) => [`${a.fileId}:${a.pageNo}`, a])).values()].slice(0, PAGE_READINGS_MAX);
  if (pages.length === 0) return out;
  const texts = (
    await db.asMember(m.userId, (q) =>
      q.query<{ pageId: string; fileId: string; pageNo: number; text: string; revision: number }>(
      `select p.id::text as "pageId", p.file_id::text as "fileId", p.page_no as "pageNo", p.text, p.text_revision as revision
       from unnest($1::uuid[], $2::int[]) as w(file_id, page_no)
       join public.evidence_pages p on p.file_id = w.file_id and p.page_no = w.page_no
       join public.evidence_files f on f.id = p.file_id and f.removed_at is null
       where p.workspace_id = $3`,
        [pages.map((p) => p.fileId), pages.map((p) => p.pageNo), m.firmId],
      ),
    )
  ).rows;
  // Read apart from the pages: where the choices can't be read yet (the table arrives just after the code that
  // reads it), a repeated quote reads as not chosen, which is the careful answer, and its page still reads.
  let picks: { pageId: string; start: number; end: number; byName: string; at: Date | string }[] = [];
  try {
    picks = (
      await db.asMember(m.userId, (q) =>
        q.query<{ pageId: string; start: number; end: number; byName: string; at: Date | string }>(
      `select s.page_id::text as "pageId", s.span_start as start, s.span_end as "end", coalesce(pr.display_name, '') as "byName", s.picked_at as at
       from public.evidence_spans s join public.evidence_pages p on p.id = s.page_id and p.text_revision = s.revision
       left join public.profiles pr on pr.id = s.picked_by
       where s.page_id = any($1::uuid[])
       order by s.picked_at desc, s.id`,
          [texts.map((t) => t.pageId)],
        ),
      )
    ).rows;
  } catch (err) {
    if (pgCode(err) !== "42P01") throw err;
  }
  for (const page of texts) {
    const key = `${page.fileId}:${page.pageNo}`;
    const seen = new Set<string>();
    for (const a of spans) {
      if (a.fileId !== page.fileId || a.pageNo !== page.pageNo || a.end > page.text.length || seen.has(`${a.start}:${a.end}`)) continue;
      seen.add(`${a.start}:${a.end}`);
      const places = locateOccurrences(page.text, page.text.slice(a.start, a.end));
      if (places.length < 2 || !places.some((p) => p.start === a.start && p.end === a.end)) continue;
      // Newest first: the newest choice that is one of this quote's places decides.
      const pick = picks.find((c) => c.pageId === page.pageId && places.some((p) => p.start === c.start && p.end === c.end));
      const list = out.get(key) ?? [];
      list.push({ ...a, revision: page.revision, places, picked: pick ? { start: pick.start, end: pick.end, byName: pick.byName, at: iso(pick.at) } : null });
      out.set(key, list);
    }
  }
  return out;
}

// ───────────────────────────── member: finding records (Firm setup slice 5) ─────────────────────────────

export const RECORD_SEARCH_MAX = 200;
/** How many records one answer holds, at most. */
export const RECORD_SEARCH_PAGE = 20;

/** No more than a search reads, cut after a whole word: a page doesn't say half of one. */
const searchable = (words: string): string => {
  const w = words.trim();
  return w.length > RECORD_SEARCH_MAX ? w.slice(0, RECORD_SEARCH_MAX + 1).replace(/\S+$/, "") || w.slice(0, RECORD_SEARCH_MAX) : w;
};

/**
 * One question to the search, as the member. A server has three connections, so no search keeps one for long: the
 * database stops it after five seconds (SQLSTATE 57014). PGlite takes the setting and stops nothing.
 */
const ask = <T>(db: SpectorDb, m: Actor, sql: string, params: unknown[]): Promise<T | undefined> =>
  db.asMember(m.userId, async (q) => {
    await q.query("set local statement_timeout = '5s'");
    return (await q.query<{ found: T }>(sql, params)).rows[0]?.found;
  });

/** Words from a page, in order; `found` where they are what was searched for. */
export type FoundWords = { text: string; found: boolean }[];

export interface FoundRecord {
  id: string;
  name: string;
  status: RecordStatus;
  /** The record's name holds the words; its pages may too. */
  byName: boolean;
  /** How many of its pages have the words. */
  pages: number;
  matter: { id: string; number: string; name: string };
  client: { id: string; name: string };
  /** The pages that fit best, three at most. `unshown`: the words are in what the file holds beside the page, not on it. */
  best: { page: number; quality: PageQuality; unshown: boolean; words: FoundWords }[];
}

export interface RecordSearch {
  /** Every record found, and every page: more than `records` when there is another screen of them. */
  total: number;
  pages: number;
  /** What the search couldn't cover: pages nobody could read, and records that aren't read yet or couldn't be. */
  unread: { pages: number; waiting: number; failed: number };
  records: FoundRecord[];
}

export interface FoundSpan {
  start: number;
  end: number;
}

/** A text from the search and the places in it, counted as the database counts: in whole characters. */
interface Placed {
  text: string;
  places: [start: number, end: number][];
}

/** The places as offsets in a JavaScript text, first to last; those that touch are one. */
function spansIn({ text, places }: Placed): FoundSpan[] {
  // Some characters count as two here (an emoji, a rare letter): only a text with one of them has to be walked through.
  let offsets: number[] | null = null;
  if (/[\u{10000}-\u{10ffff}]/u.test(text)) {
    offsets = [0];
    for (const c of text) offsets.push(offsets.at(-1)! + c.length);
  }
  const spans: FoundSpan[] = [];
  for (const [from, to] of [...places].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    const [start, end] = offsets ? [offsets[from]!, offsets[to]!] : [from, to];
    const last = spans.at(-1);
    if (last && start <= last.end) last.end = Math.max(last.end, end);
    else spans.push({ start, end });
  }
  return spans;
}

/** The cuts of a page around what was found, as one line of words. */
function foundWords(cuts: Placed[]): FoundWords {
  const words: FoundWords = [];
  const add = (text: string, found: boolean) => void (text && words.push({ text, found }));
  for (const [i, cut] of cuts.entries()) {
    if (i > 0) add(" … ", false);
    let at = 0;
    for (const s of spansIn(cut)) {
      add(cut.text.slice(at, s.start), false);
      add(cut.text.slice(s.start, s.end), true);
      at = s.end;
    }
    add(cut.text.slice(at), false);
  }
  return words;
}

/**
 * The records whose pages say the words, or whose name does: on every matter the member can open, or on one. What is
 * behind a wall is never counted, so the answer is the same as if it weren't there.
 */
export async function searchRecords(
  db: SpectorDb,
  m: Actor,
  words: string,
  where: { matterId?: string; skip?: number; limit?: number } = {},
): Promise<RecordSearch> {
  if (!words.trim() || (where.matterId !== undefined && !isUuid(where.matterId))) return { total: 0, pages: 0, unread: { pages: 0, waiting: 0, failed: 0 }, records: [] };
  type Best = Omit<FoundRecord["best"][number], "words"> & { around: Placed[] };
  type Raw = Omit<RecordSearch, "records"> & { records: (Omit<FoundRecord, "best"> & { best: Best[] })[] };
  const found = await ask<Raw>(db, m, `select public.search_records($1, $2, $3, $4, $5) as found`, [
    m.firmId,
    searchable(words),
    where.matterId ?? null,
    where.skip ?? 0,
    where.limit ?? RECORD_SEARCH_PAGE,
  ]);
  const { records, ...rest } = found!;
  return { ...rest, records: records.map((x) => ({ ...x, best: x.best.map(({ around, ...b }) => ({ ...b, words: foundWords(around) })) })) };
}

export interface FoundInRecord {
  /** Every page of the record with the words, in order. */
  pages: number[];
  /** The reading of the page asked for that the places are in; null when the record hasn't got that page. */
  revision: number | null;
  /** Where they are on the page asked for, as offsets in its text. */
  spans: FoundSpan[];
  /** Where they are in what the file holds beside that page. */
  unshown: FoundSpan[];
}

/** Where the words are inside one record. Null when the member can't open it, or it was removed. */
export async function findInRecord(db: SpectorDb, m: Actor, recordId: string, words: string, pageNo: number): Promise<FoundInRecord | null> {
  if (!isUuid(recordId)) return null;
  type Raw = { pages: number[]; revision?: number; text?: Placed | null; unshown?: Placed | null } | null;
  const found = await ask<Raw>(db, m, `select public.find_in_record($1, $2, $3) as found`, [
    recordId,
    searchable(words),
    Number.isInteger(pageNo) ? Math.min(Math.max(pageNo, 1), RECORD_MAX_PAGES) : null,
  ]);
  if (!found) return null;
  return { pages: found.pages, revision: found.revision ?? null, spans: found.text ? spansIn(found.text) : [], unshown: found.unshown ? spansIn(found.unshown) : [] };
}
