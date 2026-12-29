import { reviewCovers } from "@spector/core";
import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { Actor } from "./errors";
import { CITABLE_PAGE } from "./evidence";
import { refuseIfViewOnly } from "./view-only";

/**
 * "Review all records" (phase D, slice 5): every page of a matter's records accounted for.
 *
 * Starting a review freezes a manifest of the matter's ready records (each record's id and SHA-256, every page id),
 * with one outcome per page: analyzed, excluded (blank, unreadable or a repeat, with the page it repeats), pending
 * or failed. A run reads pending pages in order and can stop anywhere; resuming picks up by page key, and an outcome
 * is decided once, so a page is never counted twice. A record filed later makes the review stale: a refresh is a new
 * review, which keeps what the last one already read (pages never change once written).
 *
 * Members read reviews through RLS (`can_read_matter`): a walled matter's review answers as a missing one. Only the
 * server writes, and only after checking, as the member, that they can still read the matter, before every write.
 */

export type ReviewOutcome = "pending" | "analyzed" | "excluded" | "failed";
export type ExcludedReason = "blank" | "unreadable" | "duplicate";

export interface RecordReview {
  id: string;
  matterId: string;
  question: string | null;
  status: "running" | "finished";
  pagesTotal: number;
  recordsNotReady: number;
  refreshedFrom: string | null;
  startedBy: string;
  startedByName: string | null;
  createdAt: string;
  finishedAt: string | null;
  counts: Record<ReviewOutcome, number>;
  /** Ready records on the matter that the manifest doesn't hold (filed since): the review is stale. */
  newRecords: number;
  /** Records in the manifest that were removed since. */
  removedRecords: number;
  /** Pages whose text isn't the reading the manifest holds: corrected, read or typed in since. What the review found, or left out, was the page before. */
  changedPages: number;
}

export interface RecordReviewPage {
  pageId: string;
  fileId: string;
  fileName: string;
  pageNo: number;
  seq: number;
  pageKey: string;
  outcome: ReviewOutcome;
  /** A person typed in the page's text, which nobody could read. */
  typed: boolean;
  excludedReason: ExcludedReason | null;
  canonicalPageId: string | null;
  /** The record and page a repeat repeats, when the reader can still see it. */
  canonical: { fileName: string; pageNo: number } | null;
  matched: boolean | null;
  failure: string | null;
}

/** A pending page, with its text, for a run to read. */
export interface PageToReview {
  pageId: string;
  fileId: string;
  fileName: string;
  pageNo: number;
  pageKey: string;
  text: string;
}

export type StartReviewResult = { outcome: "started"; id: string } | { outcome: "not_found" };

/** What reading one page found: whether it holds the question's words (null without a question). */
export interface PageAnalysis {
  matched: boolean | null;
}

export type PageAnalyzer = (page: PageToReview, question: string | null) => Promise<PageAnalysis> | PageAnalysis;

const REMOVED_MID_RUN = "The record was removed during the review.";
const NOT_READ = "The review couldn't read this page.";

/** Whether the member can read the matter now (RLS decides; a walled, deleted or missing matter is false). */
async function canReadMatter(db: SpectorDb, m: Actor, matterId: string): Promise<boolean> {
  const r = await db.asMember(m.userId, (q) =>
    q.query("select 1 from public.matters where id = $1 and workspace_id = $2 and deleted_at is null", [matterId, m.firmId]),
  );
  return r.rows.length > 0;
}

/**
 * Starts a review of every page of the matter's ready records. With `refreshFrom` (an earlier review of the same
 * matter), pages it already analyzed keep their outcome. Not found when the member can't read the matter.
 */
export async function startRecordReview(
  db: SpectorDb,
  m: Actor,
  matterId: string,
  opts: { question?: string | null; refreshFrom?: string | null } = {},
): Promise<StartReviewResult> {
  if (!isUuid(matterId)) return { outcome: "not_found" };
  if (opts.refreshFrom != null && !isUuid(opts.refreshFrom)) return { outcome: "not_found" };
  if (!(await canReadMatter(db, m, matterId))) return { outcome: "not_found" };
  await refuseIfViewOnly(db, m, matterId);
  if (opts.refreshFrom) {
    const prior = await getRecordReview(db, m, opts.refreshFrom);
    if (!prior || prior.matterId !== matterId) return { outcome: "not_found" };
  }
  const question = opts.question?.trim() ? opts.question.trim().slice(0, 500) : null;
  const id = await db.asServer(async (q) => {
    const created = await q.query<{ id: string }>(
      `insert into public.record_reviews (matter_id, workspace_id, question, started_by, refreshed_from, records_not_ready)
       select $1, $2, $3, $4, $5,
              (select count(*)::int from public.evidence_files f
               where f.matter_id = $1 and f.removed_at is null and f.status <> 'ready')
       returning id::text as id`,
      [matterId, m.firmId, question, m.userId, opts.refreshFrom ?? null],
    );
    const reviewId = created.rows[0]!.id;
    // The manifest: every page of every ready record, in reading order. Blank, unreadable and repeated pages are
    // excluded at once, with the reason (and the page a repeat repeats).
    await q.query(
      `insert into public.record_review_pages
         (review_id, workspace_id, matter_id, page_id, file_id, file_sha256, page_no, text_revision, seq, page_key,
          outcome, excluded_reason, canonical_page_id, decided_at)
       select $1, f.workspace_id, f.matter_id, p.id, f.id, f.sha256, p.page_no, p.text_revision,
              row_number() over (order by f.created_at, f.id, p.page_no)::int,
              f.id::text || ':' || p.page_no::text,
              case when p.quality in ('blank', 'unreadable', 'duplicate') then 'excluded' else 'pending' end,
              case when p.quality in ('blank', 'unreadable', 'duplicate') then p.quality end,
              case when p.quality = 'duplicate' then p.duplicate_of end,
              case when p.quality in ('blank', 'unreadable', 'duplicate') then now() end
       from public.evidence_pages p
       join public.evidence_files f on f.id = p.file_id
       where f.matter_id = $2 and f.removed_at is null and f.status = 'ready'`,
      [reviewId, matterId],
    );
    // A refresh keeps what the earlier review read, for a page whose text is the reading it read: a page
    // corrected since is read again.
    if (opts.refreshFrom) {
      await q.query(
        `update public.record_review_pages n
         set outcome = 'analyzed', matched = o.matched, decided_at = o.decided_at
         from public.record_review_pages o
         where n.review_id = $1 and o.review_id = $2 and o.page_id = n.page_id
           and o.text_revision = n.text_revision
           and o.outcome = 'analyzed' and n.outcome = 'pending'
           and (select question from public.record_reviews where id = $1) is not distinct from
               (select question from public.record_reviews where id = $2)`,
        [reviewId, opts.refreshFrom],
      );
    }
    await q.query(
      `update public.record_reviews r
       set pages_total = (select count(*)::int from public.record_review_pages where review_id = r.id)
       where r.id = $1`,
      [reviewId],
    );
    await finishIfDone(q, reviewId);
    return reviewId;
  });
  return { outcome: "started", id };
}

type Q = Queryable;

/** A review finishes when every page is analyzed or excluded; a failed page keeps it open, to be tried again. */
async function finishIfDone(q: Q, reviewId: string): Promise<boolean> {
  const r = await q.query(
    `update public.record_reviews set status = 'finished', finished_at = now()
     where id = $1 and status = 'running'
       and not exists (select 1 from public.record_review_pages where review_id = $1 and outcome in ('pending', 'failed'))
     returning id`,
    [reviewId],
  );
  return r.rows.length > 0;
}

const REVIEW_SELECT = `
  select r.id::text as id, r.matter_id::text as "matterId", r.question, r.status, r.pages_total as "pagesTotal",
         r.records_not_ready as "recordsNotReady", r.refreshed_from::text as "refreshedFrom",
         r.started_by::text as "startedBy", pr.display_name as "startedByName",
         r.created_at::text as "createdAt", r.finished_at::text as "finishedAt",
         (select count(*)::int from public.record_review_pages x where x.review_id = r.id and x.outcome = 'pending') as pending,
         (select count(*)::int from public.record_review_pages x where x.review_id = r.id and x.outcome = 'analyzed') as analyzed,
         (select count(*)::int from public.record_review_pages x where x.review_id = r.id and x.outcome = 'excluded') as excluded,
         (select count(*)::int from public.record_review_pages x where x.review_id = r.id and x.outcome = 'failed') as failed,
         (select count(*)::int from public.evidence_files f
          where f.matter_id = r.matter_id and f.removed_at is null and f.status = 'ready'
            and not exists (select 1 from public.record_review_pages x where x.review_id = r.id and x.file_id = f.id)
            and exists (select 1 from public.evidence_pages p where p.file_id = f.id)) as "newRecords",
         (select count(distinct x.file_id)::int from public.record_review_pages x
          join public.evidence_files f on f.id = x.file_id
          where x.review_id = r.id and f.removed_at is not null) as "removedRecords",
         (select count(*)::int from public.record_review_pages x
          join public.evidence_pages p on p.id = x.page_id
          join public.evidence_files f on f.id = x.file_id
          where x.review_id = r.id and f.removed_at is null and p.text_revision <> x.text_revision) as "changedPages"
  from public.record_reviews r
  left join public.profiles pr on pr.id = r.started_by`;

type ReviewRow = Omit<RecordReview, "counts"> & Record<ReviewOutcome, number>;

const toReview = ({ pending, analyzed, excluded, failed, ...r }: ReviewRow): RecordReview => ({
  ...r,
  counts: { pending, analyzed, excluded, failed },
});

/** A review, with its counts and whether it's stale. Null when it's missing or the member can't read its matter. */
export async function getRecordReview(db: SpectorDb, m: Actor, reviewId: string): Promise<RecordReview | null> {
  if (!isUuid(reviewId)) return null;
  const r = await db.asMember(m.userId, (q) => q.query<ReviewRow>(`${REVIEW_SELECT} where r.id = $1 and r.workspace_id = $2`, [reviewId, m.firmId]));
  return r.rows[0] ? toReview(r.rows[0]) : null;
}

/** The matter's newest review, or null (none, or the member can't read the matter). */
export async function latestRecordReview(db: SpectorDb, m: Actor, matterId: string): Promise<RecordReview | null> {
  if (!isUuid(matterId)) return null;
  const r = await db.asMember(m.userId, (q) =>
    q.query<ReviewRow>(`${REVIEW_SELECT} where r.matter_id = $1 and r.workspace_id = $2 order by r.created_at desc, r.id desc limit 1`, [
      matterId,
      m.firmId,
    ]),
  );
  return r.rows[0] ? toReview(r.rows[0]) : null;
}

/** Every page of a review with its outcome, in reading order. Empty when the member can't read it. */
export async function listRecordReviewPages(db: SpectorDb, m: Actor, reviewId: string): Promise<RecordReviewPage[]> {
  if (!isUuid(reviewId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<Omit<RecordReviewPage, "canonical"> & { canonicalFile: string | null; canonicalPage: number | null }>(
      `select x.page_id::text as "pageId", x.file_id::text as "fileId", f.name as "fileName", x.page_no as "pageNo",
              x.seq, x.page_key as "pageKey", x.outcome, x.excluded_reason as "excludedReason",
              x.canonical_page_id::text as "canonicalPageId", cf.name as "canonicalFile", cp.page_no as "canonicalPage",
              x.matched, x.failure, coalesce(p.quality = 'typed', false) as typed
       from public.record_review_pages x
       left join public.evidence_pages p on p.id = x.page_id
       join public.evidence_files f on f.id = x.file_id
       left join public.evidence_pages cp on cp.id = x.canonical_page_id
       left join public.evidence_files cf on cf.id = cp.file_id
       where x.review_id = $1 and x.workspace_id = $2
       order by x.seq`,
      [reviewId, m.firmId],
    ),
  );
  return r.rows.map(({ canonicalFile, canonicalPage, ...p }) => ({
    ...p,
    canonical: canonicalFile !== null && canonicalPage !== null ? { fileName: canonicalFile, pageNo: canonicalPage } : null,
  }));
}

/** The next pending pages of a review, in reading order, with their text. Empty when none, or it can't be read. */
export async function nextPagesToReview(db: SpectorDb, m: Actor, reviewId: string, limit = 10): Promise<PageToReview[]> {
  if (!isUuid(reviewId)) return [];
  const r = await db.asMember(m.userId, (q) =>
    q.query<PageToReview>(
      `select x.page_id::text as "pageId", x.file_id::text as "fileId", f.name as "fileName", x.page_no as "pageNo",
              x.page_key as "pageKey", p.text
       from public.record_review_pages x
       join public.evidence_pages p on p.id = x.page_id
       join public.evidence_files f on f.id = x.file_id
       where x.review_id = $1 and x.workspace_id = $2 and x.outcome = 'pending'
       order by x.seq
       limit $3`,
      [reviewId, m.firmId, Math.max(1, Math.min(limit, 100))],
    ),
  );
  return r.rows;
}

export type OutcomeWrite = { outcome: "analyzed"; matched: boolean | null } | { outcome: "failed"; failure: string };

/**
 * Decides one pending page's outcome. Before writing, checks as the member that they can still read the matter
 * (and so the page); "not_found" writes nothing. A page whose record was removed since is recorded as failed, with
 * that reason. "decided" when the page already had an outcome (a resumed run, or two at once): it is never
 * counted twice.
 */
export async function recordPageOutcome(
  db: SpectorDb,
  m: Actor,
  reviewId: string,
  pageId: string,
  write: OutcomeWrite,
): Promise<"ok" | "decided" | "not_found"> {
  if (!isUuid(reviewId) || !isUuid(pageId)) return "not_found";
  const seen = await db.asMember(m.userId, (q) =>
    q.query<{ removed: boolean }>(
      `select f.removed_at is not null as removed
       from public.record_review_pages x
       join public.evidence_files f on f.id = x.file_id
       join public.matters mt on mt.id = x.matter_id and mt.deleted_at is null
       where x.review_id = $1 and x.page_id = $2 and x.workspace_id = $3`,
      [reviewId, pageId, m.firmId],
    ),
  );
  const row = seen.rows[0];
  if (!row) return "not_found";
  const final: OutcomeWrite = row.removed ? { outcome: "failed", failure: REMOVED_MID_RUN } : write;
  return db.asServer(async (q) => {
    const r = await q.query(
      `update public.record_review_pages
       set outcome = $3, matched = $4, failure = $5, decided_at = now()
       where review_id = $1 and page_id = $2 and outcome = 'pending'
       returning page_id`,
      [
        reviewId,
        pageId,
        final.outcome,
        final.outcome === "analyzed" ? final.matched : null,
        final.outcome === "failed" ? final.failure.slice(0, 300) : null,
      ],
    );
    if (r.rows.length === 0) return "decided" as const;
    await finishIfDone(q, reviewId);
    return "ok" as const;
  });
}

/** Puts a review's failed pages back to pending, to be read again. Returns how many; 0 when it can't be read. */
export async function retryFailedReviewPages(db: SpectorDb, m: Actor, reviewId: string): Promise<number> {
  const review = await getRecordReview(db, m, reviewId);
  if (!review || review.counts.failed === 0) return 0;
  await refuseIfViewOnly(db, m, review.matterId);
  const r = await db.asServer((q) =>
    q.query(
      `update public.record_review_pages x set outcome = 'pending', failure = null, decided_at = null
       from public.evidence_files f
       where x.review_id = $1 and x.outcome = 'failed' and f.id = x.file_id and f.removed_at is null
       returning x.page_id`,
      [reviewId],
    ),
  );
  return r.rows.length;
}

export interface ReviewRunResult {
  /** Pages this run decided. */
  decided: number;
  /** The review after the run, or null when the member can no longer read it (the run stopped, writing nothing). */
  review: RecordReview | null;
}

/**
 * Reads up to `maxPages` pending pages of a review with `analyze`, deciding each one's outcome. An analyzer that
 * throws makes that page failed, never the run. Stops early when `signal` aborts or the member loses access.
 * Resuming is calling it again: it picks up at the next pending page.
 */
export async function runRecordReview(
  db: SpectorDb,
  m: Actor,
  reviewId: string,
  analyze: PageAnalyzer,
  opts: { maxPages?: number; signal?: AbortSignal } = {},
): Promise<ReviewRunResult> {
  const review = await getRecordReview(db, m, reviewId);
  if (!review) return { decided: 0, review: null };
  await refuseIfViewOnly(db, m, review.matterId);
  let left = Math.max(0, opts.maxPages ?? Number.POSITIVE_INFINITY);
  let decided = 0;
  while (left > 0 && !opts.signal?.aborted) {
    const pages = await nextPagesToReview(db, m, reviewId, Math.min(left, 25));
    if (pages.length === 0) break;
    for (const page of pages) {
      if (left <= 0 || opts.signal?.aborted) break;
      let write: OutcomeWrite;
      try {
        const found = await analyze(page, review.question);
        write = { outcome: "analyzed", matched: review.question ? found.matched : null };
      } catch {
        write = { outcome: "failed", failure: NOT_READ };
      }
      const done = await recordPageOutcome(db, m, reviewId, page.pageId, write);
      if (done === "not_found") return { decided, review: await getRecordReview(db, m, reviewId) };
      if (done === "ok") decided += 1;
      left -= 1;
    }
  }
  // Two runs deciding the last pages at once each see the other's page as pending, so neither finishes the
  // review inside its own write. Asked again here, after both have landed, one of them does.
  await db.asServer((q) => finishIfDone(q, reviewId));
  return { decided, review: await getRecordReview(db, m, reviewId) };
}

/** What an answer from search rested on: the matter's readable pages, and its newest review then. */
export interface MatterRecordScope {
  pages: number;
  review: { id: string; covers: boolean; finishedAt: string | null } | null;
}

/**
 * The matter's readable record pages (on ready records, not removed; never blank, unreadable or repeated) and its
 * newest review, as the member. Null when the member can't read the matter.
 */
export async function matterRecordScope(db: SpectorDb, m: Actor, matterId: string): Promise<MatterRecordScope | null> {
  if (!isUuid(matterId) || !(await canReadMatter(db, m, matterId))) return null;
  const counted = await db.asMember(m.userId, (q) =>
    q.query<{ pages: number }>(
      `select count(*)::int as pages
       from public.evidence_pages p join public.evidence_files f on f.id = p.file_id
       where p.matter_id = $1 and p.workspace_id = $2 and f.removed_at is null and f.status = 'ready'
         and p.quality ${CITABLE_PAGE}`,
      [matterId, m.firmId],
    ),
  );
  const latest = await latestRecordReview(db, m, matterId);
  const covers = latest !== null && reviewCovers(latest);
  return {
    pages: counted.rows[0]?.pages ?? 0,
    review: latest ? { id: latest.id, covers, finishedAt: latest.finishedAt } : null,
  };
}
