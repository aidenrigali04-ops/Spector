import "server-only";
import type { Queryable } from "@spector/db";
import type { AnswerType } from "@/lib/review-tables";
import { row, rows } from "@/server/sql";

/*
 * Review tables (phase 5, slice 1): the same questions asked across a matter's records, each cell answered by a
 * person. Every read runs as the signed-in member: the matter walls decide what exists, so a walled table, its
 * questions, rows and cells are zero rows, the same as a missing one.
 */


/** A table in the list. */
export interface ReviewTableSummary {
  id: string;
  name: string;
  matterId: string;
  matterLabel: string;
  createdByName: string;
  createdAt: string;
  documents: number;
  questions: number;
  answered: number;
}

export interface ReviewQuestion {
  id: string;
  question: string;
  answerType: AnswerType;
  choices: string[] | null;
  version: number;
}

export interface ReviewDocument {
  id: string;
  fileId: string;
  name: string;
  /** The record was removed from the matter after it was added here. */
  removed: boolean;
  /** The row's latest decision is to leave it out, with why. */
  excluded: { reason: string; byName: string; at: string } | null;
}

/** Where an answer came from: a passage of the row's record, by the Records viewer's page and span. */
export interface ReviewSource {
  pageNo: number;
  start: number;
  end: number;
  /** The passage as it read when it was linked. */
  quote: string;
  linkedByName: string;
  linkedAt: string;
  /** Which reading of the page's text the page is on now (the Records viewer's `r`); null when the page is gone. */
  revision: number | null;
  /** The passage no longer reads so: its record was removed, or its page is gone or reads differently now. */
  stale: boolean;
}

export type ReviewDecision = "reviewed" | "needs_review";

/** A cell's latest review decision. */
export interface ReviewState {
  decision: ReviewDecision;
  reason: string | null;
  byName: string;
  at: string;
  /** The answer changed after this decision. */
  outdated: boolean;
}

export interface ReviewCell {
  rowId: string;
  columnId: string;
  answer: string;
  answeredByName: string;
  answeredAt: string;
  source: ReviewSource | null;
  review: ReviewState | null;
  /** A mark of the answer and source as read here: a decision names it, so it is on what the reviewer saw. */
  seen: string;
}

/** A page of a row's record, to link a passage from. */
export interface SourcePage {
  id: string;
  pageNo: number;
  text: string;
}

export interface ReviewTable {
  id: string;
  name: string;
  matterId: string;
  matterLabel: string;
  /** The matter was deleted: the table reads, nothing new is added. */
  matterDeleted: boolean;
  createdByName: string;
  createdAt: string;
  questions: ReviewQuestion[];
  documents: ReviewDocument[];
  cells: ReviewCell[];
}

/** A record on the table's matter that isn't a row yet. */
export interface AddableRecord {
  id: string;
  name: string;
  createdAt: string;
}

/** A matter a table can be made on. */
export interface MatterChoice {
  id: string;
  label: string;
}

const MATTER_LABEL = "concat_ws(' · ', nullif(m.number, ''), m.name)";
const PERSON = (col: string) => `coalesce(nullif((select p.display_name from public.profiles p where p.id = ${col}), ''), 'Former member')`;

/** What a reviewer saw of a cell: its answer and its source as stored. Changes whenever either does. */
export const SEEN = "md5(concat_ws('|', c.answer, c.source_page_no, c.source_start, c.source_end, c.source_quote))";

/** A cell with its source (and whether it is stale) and its latest review decision. */
const CELLS = `select c.row_id as "rowId", c.column_id as "columnId", c.answer, ${PERSON("c.answered_by")} as "answeredByName",
              c.answered_at as "answeredAt",
              case when c.source_start is not null then json_build_object(
                'pageNo', c.source_page_no, 'start', c.source_start, 'end', c.source_end, 'quote', c.source_quote,
                'linkedByName', ${PERSON("c.source_linked_by")}, 'linkedAt', c.source_linked_at, 'revision', p.text_revision,
                'stale', f.removed_at is not null or p.id is null
                         or substr(p.text, c.source_start + 1, c.source_end - c.source_start) is distinct from c.source_quote
              ) end as source,
              case when d.decision is not null then json_build_object(
                'decision', d.decision, 'reason', d.reason, 'byName', ${PERSON("d.decided_by")}, 'at', d.decided_at,
                'outdated', c.answered_at > d.decided_at or coalesce(c.source_changed_at > d.decided_at, false)
              ) end as review,
              ${SEEN} as seen
       from public.review_cells c
       join public.review_rows r on r.id = c.row_id
       join public.evidence_files f on f.id = r.file_id
       left join public.evidence_pages p on p.id = c.source_page_id
       left join lateral (
         select x.decision, x.reason, x.decided_by, x.decided_at from public.review_decisions x
         where x.row_id = c.row_id and x.column_id = c.column_id order by x.decided_at desc, x.id desc limit 1
       ) d on true`;

/** One cell as it reads now, or null. */
export async function reviewCellOn(q: Queryable, firmId: string, rowId: string, columnId: string): Promise<ReviewCell | null> {
  return row<ReviewCell>(q, `${CELLS} where c.row_id = $1 and c.column_id = $2 and c.workspace_id = $3`, [rowId, columnId, firmId]);
}

/** The firm's tables the member can read, newest first. */
export function listReviewTablesOn(q: Queryable, firmId: string): Promise<ReviewTableSummary[]> {
  return rows<ReviewTableSummary>(
    q,
    `select t.id, t.name, t.matter_id as "matterId", ${MATTER_LABEL} as "matterLabel",
            ${PERSON("t.created_by")} as "createdByName", t.created_at as "createdAt",
            (select count(*)::int from public.review_rows r where r.table_id = t.id) as documents,
            (select count(*)::int from public.review_columns c where c.table_id = t.id) as questions,
            (select count(*)::int from public.review_cells x where x.table_id = t.id) as answered
     from public.review_tables t
     join public.matters m on m.id = t.matter_id
     where t.workspace_id = $1
     order by t.created_at desc, t.id`,
    [firmId],
  );
}

/** One table with its questions, documents and answers, or null when it's missing or behind a wall. */
export async function getReviewTableOn(q: Queryable, firmId: string, id: string): Promise<ReviewTable | null> {
  const head = await row<Omit<ReviewTable, "questions" | "documents" | "cells">>(
    q,
    `select t.id, t.name, t.matter_id as "matterId", ${MATTER_LABEL} as "matterLabel",
            m.deleted_at is not null as "matterDeleted",
            ${PERSON("t.created_by")} as "createdByName", t.created_at as "createdAt"
     from public.review_tables t
     join public.matters m on m.id = t.matter_id
     where t.id = $1 and t.workspace_id = $2`,
    [id, firmId],
  );
  if (!head) return null;
  const [questions, documents, cells] = await Promise.all([
    rows<ReviewQuestion>(
      q,
      `select id, question, answer_type as "answerType", choices, version
       from public.review_columns where table_id = $1 order by position, created_at`,
      [id],
    ),
    rows<ReviewDocument>(
      q,
      `select r.id, r.file_id as "fileId", f.name, f.removed_at is not null as removed,
              case when d.decision = 'excluded' then json_build_object(
                'reason', d.reason, 'byName', ${PERSON("d.decided_by")}, 'at', d.decided_at) end as excluded
       from public.review_rows r
       join public.evidence_files f on f.id = r.file_id
       left join lateral (
         select x.decision, x.reason, x.decided_by, x.decided_at from public.review_decisions x
         where x.row_id = r.id and x.column_id is null order by x.decided_at desc, x.id desc limit 1
       ) d on true
       where r.table_id = $1 order by r.position, r.created_at`,
      [id],
    ),
    rows<ReviewCell>(q, `${CELLS} where c.table_id = $1`,
      [id],
    ),
  ]);
  return { ...head, questions, documents, cells };
}

/** The live records on the table's matter that aren't rows yet, newest first. */
export function addableRecordsOn(q: Queryable, firmId: string, tableId: string): Promise<AddableRecord[]> {
  return rows<AddableRecord>(
    q,
    `select f.id, f.name, f.created_at as "createdAt"
     from public.review_tables t
     join public.evidence_files f on f.matter_id = t.matter_id and f.removed_at is null
     where t.id = $1 and t.workspace_id = $2
       and not exists (select 1 from public.review_rows r where r.table_id = t.id and r.file_id = f.id)
     order by f.created_at desc, f.id`,
    [tableId, firmId],
  );
}

/** The most pages the source picker loads at once. */
export const SOURCE_PAGES_MAX = 300;

/** The pages of a row's record that have text, in order (a removed record has none to link). Empty when the row is missing or behind a wall. */
export function sourcePagesOn(q: Queryable, firmId: string, rowId: string): Promise<SourcePage[]> {
  return rows<SourcePage>(
    q,
    `select p.id, p.page_no as "pageNo", p.text
     from public.review_rows r
     join public.evidence_files f on f.id = r.file_id and f.removed_at is null
     join public.evidence_pages p on p.file_id = r.file_id
     where r.id = $1 and r.workspace_id = $2 and length(btrim(p.text)) > 0
     order by p.page_no
     limit ${SOURCE_PAGES_MAX}`,
    [rowId, firmId],
  );
}

/** The matters the member can read that aren't deleted, by number. */
export function mattersForTablesOn(q: Queryable, firmId: string): Promise<MatterChoice[]> {
  return rows<MatterChoice>(
    q,
    `select m.id, ${MATTER_LABEL} as label from public.matters m
     where m.workspace_id = $1 and m.deleted_at is null
     order by m.number nulls last, m.name`,
    [firmId],
  );
}
