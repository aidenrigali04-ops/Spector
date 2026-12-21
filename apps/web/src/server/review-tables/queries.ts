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
}

export interface ReviewCell {
  rowId: string;
  columnId: string;
  answer: string;
  answeredByName: string;
  answeredAt: string;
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
      `select r.id, r.file_id as "fileId", f.name, f.removed_at is not null as removed
       from public.review_rows r join public.evidence_files f on f.id = r.file_id
       where r.table_id = $1 order by r.position, r.created_at`,
      [id],
    ),
    rows<ReviewCell>(
      q,
      `select row_id as "rowId", column_id as "columnId", answer, ${PERSON("answered_by")} as "answeredByName",
              answered_at as "answeredAt"
       from public.review_cells where table_id = $1`,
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
