import type { SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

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
export type PageTextSource = "layer" | "ocr" | "none";
export type PageQuality = "ok" | "low_confidence" | "unreadable" | "blank" | "duplicate";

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
  rotation: 0 | 90 | 180 | 270;
  duplicateOfPageNo: number | null;
  /** The page of another record this page repeats, when it isn't on the same record. */
  duplicateOfFileId: string | null;
  imagePath: string | null;
}

export type FileRecordResult =
  | { outcome: "filed"; id: string; storagePath: string }
  | { outcome: "duplicate"; existingId: string }
  | { outcome: "invalid" }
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
         f.storage_path as "storagePath", f.kind, f.received_on::text as "receivedOn", f.document_date::text as "documentDate",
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

/** A walled or missing matter (the trigger's error), a deleted one, or a row-level security refusal. */
const refused = (err: unknown) => {
  const code = pgCode(err);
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
              p.quality_reason as "qualityReason", p.rotation,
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

// ───────────────────────────── member writes ─────────────────────────────

/**
 * Files a record on a matter before its bytes are uploaded. The database picks the storage path; the server
 * signs an upload to it, and processing checks the uploaded bytes against `sha256` before reading a page.
 */
export async function fileRecord(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  input: { name: string; sha256: string; bytes: number },
): Promise<FileRecordResult> {
  const name = input.name.trim();
  if (
    !name ||
    name.length > RECORD_NAME_MAX ||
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
         select $1, $2, $3, $4, 'application/pdf', '', $5
         where exists (select 1 from public.matters where id = $1 and workspace_id = $6)
         returning id::text as id, storage_path as "storagePath"`,
        [matterId, name, input.sha256, input.bytes, m.userId, m.firmId],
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
                 bytes::bigint as bytes, storage_path as "storagePath"`,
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
  rotation?: 0 | 90 | 180 | 270;
  /** 16 hex characters: a perceptual hash of the page image, for duplicate detection. */
  imageHash?: string;
  /** A page of the same record this page repeats. */
  duplicateOfPage?: number;
  /** A page of another record on the same matter this page repeats. */
  duplicateOfPageId?: string;
  imagePath?: string;
}

/** Writes a batch of a record's pages, once. A page already written is refused (the batch rolls back). */
export async function writeRecordPages(db: SpectorDb, fileId: string, pages: PageToWrite[]): Promise<void> {
  if (!isUuid(fileId) || pages.length === 0) return;
  await db.asServer(async (q) => {
    for (const p of [...pages].sort((a, b) => a.pageNo - b.pageNo)) {
      await q.query(
        `insert into public.evidence_pages
           (file_id, workspace_id, matter_id, page_no, text, text_source, quality, quality_reason, rotation, image_hash, image_path, duplicate_of)
         select $1, f.workspace_id, f.matter_id, $2, $3, $4, $5, $6, $7, $8, $9,
                 coalesce($10::uuid, (select d.id from public.evidence_pages d where d.file_id = $1 and d.page_no = $11))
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
        ],
      );
    }
  });
}

/** Marks a record ready and records its quality summary, counted from its pages. */
export async function finishRecordProcessing(db: SpectorDb, id: string): Promise<void> {
  await db.asServer((q) =>
    q.query(
      `update public.evidence_files f
       set status = 'ready', failure = null, processed_at = now(),
           page_count = s.total, pages_text = s.layer, pages_ocr = s.ocr, pages_flagged = s.flagged
       from (
         select count(*)::int as total,
                count(*) filter (where quality = 'ok' and text_source = 'layer')::int as layer,
                count(*) filter (where quality = 'ok' and text_source = 'ocr')::int as ocr,
                count(*) filter (where quality <> 'ok')::int as flagged
         from public.evidence_pages where file_id = $1
       ) s
       where f.id = $1 and f.status = 'processing'`,
      [id],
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
 * Claims a queued record for processing, or resumes one already processing (a crashed or retried run).
 * Null when it is missing, removed, ready or failed.
 */
export async function claimRecordProcessing(db: SpectorDb, id: string): Promise<RecordToProcess | null> {
  if (!isUuid(id)) return null;
  const r = await db.asServer((q) =>
    q.query<Omit<RecordToProcess, "bytes"> & { bytes: number | string }>(
      `update public.evidence_files set status = 'processing', failure = null
       where id = $1 and status in ('queued', 'processing') and removed_at is null
       returning id::text as id, workspace_id::text as "workspaceId", matter_id::text as "matterId", sha256,
                 bytes::bigint as bytes, storage_path as "storagePath"`,
      [id],
    ),
  );
  const row = r.rows[0];
  return row ? { ...row, bytes: Number(row.bytes) } : null;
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
  quality: "ok" | "low_confidence";
  text: string;
  score: number;
}

/** `about` as an OR of its English lexemes, so a few right words match without every word; null when none. */
const PAGE_QUERY = `nullif(replace(plainto_tsquery('english', $3)::text, ' & ', ' | '), '')::tsquery`;

/**
 * The matter's record pages that best match `about`, best first. Only pages a person could rely on are found:
 * read (or flagged for review), on a ready record that isn't removed; never a blank, unreadable or repeated page.
 * Empty when the member can't read the matter, or nothing matches.
 */
export async function searchRecordPages(db: SpectorDb, m: Actor, matterId: string, about: string, limit = 8): Promise<RecordPageHit[]> {
  if (!isUuid(matterId) || !about.trim()) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<RecordPageHit>(
      `select p.id::text as "pageId", f.id::text as "fileId", f.name as "fileName", p.page_no as "pageNo", p.quality, p.text,
              ts_rank(p.search, ${PAGE_QUERY})::float8 as score
       from public.evidence_pages p
       join public.evidence_files f on f.id = p.file_id
       where p.matter_id = $1 and p.workspace_id = $2 and f.removed_at is null and f.status = 'ready'
         and p.quality in ('ok', 'low_confidence') and p.search @@ ${PAGE_QUERY}
       order by score desc, f.created_at, p.page_no
       limit $4`,
      [matterId, m.firmId, about, Math.max(1, Math.min(limit, 20))],
    ),
  );
  return r.rows;
}

/** One record page by number, for a link to it. Null when the member can't read it. */
export async function getRecordPage(
  db: SpectorDb,
  m: Actor,
  fileId: string,
  pageNo: number,
): Promise<{ pageId: string; fileId: string; matterId: string; fileName: string; pageNo: number; text: string } | null> {
  if (!isUuid(fileId) || !Number.isInteger(pageNo) || pageNo < 1) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<{ pageId: string; fileId: string; matterId: string; fileName: string; pageNo: number; text: string }>(
      `select p.id::text as "pageId", f.id::text as "fileId", f.matter_id::text as "matterId", f.name as "fileName", p.page_no as "pageNo", p.text
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
       where p.file_id = $1 and p.page_no = $2 and p.workspace_id = $3`,
      [fileId, pageNo, m.firmId],
    ),
  );
  return r.rows[0] ?? null;
}
