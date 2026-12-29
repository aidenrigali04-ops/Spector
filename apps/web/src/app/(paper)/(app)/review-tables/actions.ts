"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ANSWER_TYPES } from "@/lib/review-tables";
import {
  addableRecordsOn,
  keptAnswersOn,
  reviewCellOn,
  SEEN,
  sourcePagesOn,
  type AddableRecord,
  type KeptAnswer,
  type ReviewCell,
  type SourcePage,
} from "@/server/review-tables/queries";
import { viewOnlyWords } from "@/server/crm/view-only";
import { row, rows, tryAsViewer, type DbError } from "@/server/sql";

/*
 * What a review table does as the signed-in person (phase 5, slice 1): make a table on a matter, rename it, add
 * questions and documents, and answer or clear a cell. The database decides who may, behind the matter walls: a
 * walled table answers as a missing one, and an answer that doesn't fit its question is refused there too.
 */

export type Done<T = object> = ({ ok: true } & T) | { ok: false; message: string };

const GONE = "This table was deleted, or you no longer have access to it.";
const FAILED = "Something went wrong. Try again.";

const Id = z.uuid();
const Name = z.string().trim().min(1).max(200);
const Question = z.object({
  question: z.string().trim().min(1).max(1000),
  answerType: z.enum(ANSWER_TYPES),
  choices: z.array(z.string().trim().max(100)).max(50).nullable(),
});

/** A refusal as the person reads it. A walled or missing thing fails as 23503; one that doesn't fit, as 23514. */
function refusal(error: DbError, what: string, fits?: string): { ok: false; message: string } {
  const viewed = viewOnlyWords(error);
  if (viewed) return { ok: false, message: viewed };
  if (error.code === "23503" || error.code === "42501") return { ok: false, message: GONE };
  if (error.code === "23514") return { ok: false, message: fits ?? error.message };
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
}

const EXCLUDED = "This document is excluded from review. Bring it back into review first.";
const ASKED_AGAIN = "This suggestion changed after you opened the table. Reload to see it.";
const REPLACED = "This question was changed after you opened the table. Reload to see its new version.";

/** A refusal because the document is excluded or the question has a newer version, in words; null for any other error. */
function closed(error: DbError): { ok: false; message: string } | null {
  if (error.code !== "23514") return null;
  if (/excluded from review/.test(error.message ?? "")) return { ok: false, message: EXCLUDED };
  if (/newer version/.test(error.message ?? "")) return { ok: false, message: REPLACED };
  return null;
}

/** Makes a table on a matter and returns its id. */
export async function createReviewTable(input: { matterId: string; name: string }): Promise<Done<{ id: string }>> {
  const matter = Id.safeParse(input.matterId);
  const name = Name.safeParse(input.name);
  if (!matter.success) return { ok: false, message: "Choose a matter." };
  if (!name.success) return { ok: false, message: "Give the table a name of up to 200 characters." };
  const { data, error } = await tryAsViewer((q, v) =>
    row<{ id: string }>(
      q,
      `insert into public.review_tables (matter_id, workspace_id, name, created_by)
       select $1, $2, $3, $4 where exists (select 1 from public.matters where id = $1 and workspace_id = $2)
       returning id`,
      [matter.data, v.firm.id, name.data, v.id],
    ),
  );
  if (error) {
    if (error.code === "23503") return { ok: false, message: "This matter was deleted, or you no longer have access to it." };
    return refusal(error, "make a review table", "Nothing new can be made on a deleted matter.");
  }
  if (!data) return { ok: false, message: "This matter was deleted, or you no longer have access to it." };
  revalidatePath("/review-tables");
  return { ok: true, id: data.id };
}

export async function renameReviewTable(id: string, name: string): Promise<Done> {
  const parsed = Name.safeParse(name);
  if (!Id.safeParse(id).success) return { ok: false, message: GONE };
  if (!parsed.success) return { ok: false, message: "Give the table a name of up to 200 characters." };
  const { data, error } = await tryAsViewer((q, v) =>
    rows(q, "update public.review_tables set name = $3 where id = $1 and workspace_id = $2 returning id", [id, v.firm.id, parsed.data]),
  );
  if (error) return refusal(error, "rename a review table");
  if (data.length === 0) return { ok: false, message: GONE };
  revalidatePath(`/review-tables/${id}`);
  return { ok: true };
}

/** Adds a question as the table's last column. */
export async function addReviewQuestion(
  tableId: string,
  input: { question: string; answerType: string; choices: string[] | null },
): Promise<Done<{ id: string }>> {
  if (!Id.safeParse(tableId).success) return { ok: false, message: GONE };
  const parsed = Question.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Write a question of up to 1000 characters and choose its answer type." };
  const { question, answerType } = parsed.data;
  const choices = answerType === "choice" ? (parsed.data.choices ?? []).filter((c) => c.length > 0) : null;
  if (answerType === "choice" && (!choices || choices.length === 0)) return { ok: false, message: "List at least one choice." };
  const { data, error } = await tryAsViewer((q, v) =>
    row<{ id: string }>(
      q,
      `insert into public.review_columns (table_id, workspace_id, matter_id, question, answer_type, choices, created_by)
       select t.id, t.workspace_id, t.matter_id, $3, $4, $5, $6 from public.review_tables t where t.id = $1 and t.workspace_id = $2
       returning id`,
      [tableId, v.firm.id, question, answerType, choices, v.id],
    ),
  );
  if (error) return refusal(error, "add a question", "A table has at most 50 questions, and each choice is up to 100 characters.");
  if (!data) return { ok: false, message: GONE };
  revalidatePath(`/review-tables/${tableId}`);
  return { ok: true, id: data.id };
}

/**
 * Changes a question by a new version. The earlier version stays with its answers, sources and decisions, closed;
 * the new one takes its place with no answers.
 */
export async function editReviewQuestion(
  columnId: string,
  input: { question: string; answerType: string; choices: string[] | null },
): Promise<Done<{ id: string }>> {
  if (!Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const parsed = Question.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Write a question of up to 1000 characters and choose its answer type." };
  const { question, answerType } = parsed.data;
  const choices = answerType === "choice" ? (parsed.data.choices ?? []).filter((c) => c.length > 0) : null;
  if (answerType === "choice" && (!choices || choices.length === 0)) return { ok: false, message: "List at least one choice." };
  const { data, error } = await tryAsViewer((q, v) =>
    row<{ id: string; tableId: string }>(
      q,
      `insert into public.review_columns (table_id, workspace_id, matter_id, question, answer_type, choices, created_by, replaces)
       select c.table_id, c.workspace_id, c.matter_id, $3, $4, $5, $6, c.id from public.review_columns c where c.id = $1 and c.workspace_id = $2
       returning id, table_id as "tableId"`,
      [columnId, v.firm.id, question, answerType, choices, v.id],
    ),
  );
  if (error) {
    // Two people changing the same question at once: the second meets the first's version.
    if (error.code === "23505" || /newer version/.test(error.message ?? "")) return { ok: false, message: REPLACED };
    if (/changes nothing/.test(error.message ?? "")) return { ok: false, message: "Change the question, its answer type or its choices first." };
    return refusal(error, "change a question", "Each choice is up to 100 characters.");
  }
  if (!data) return { ok: false, message: GONE };
  revalidatePath(`/review-tables/${data.tableId}`);
  return { ok: true, id: data.id };
}

/** The answers kept under a question's earlier versions, read when its history is opened. */
export async function listKeptAnswers(columnId: string): Promise<Done<{ kept: KeptAnswer[] }>> {
  if (!Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q, v) => keptAnswersOn(q, v.firm.id, columnId));
  if (error) return refusal(error, "read a question's earlier answers");
  return { ok: true, kept: data };
}

/** The matter's records that could be added as documents. */
export async function listAddableRecords(tableId: string): Promise<Done<{ records: AddableRecord[] }>> {
  if (!Id.safeParse(tableId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q, v) => addableRecordsOn(q, v.firm.id, tableId));
  if (error) return refusal(error, "list a matter's records");
  return { ok: true, records: data };
}

/** Adds records as document rows, in the order given. All or none. */
export async function addReviewDocuments(tableId: string, fileIds: string[]): Promise<Done<{ added: number }>> {
  if (!Id.safeParse(tableId).success) return { ok: false, message: GONE };
  const ids = z.array(Id).min(1).max(500).safeParse([...new Set(fileIds)]);
  if (!ids.success) return { ok: false, message: "Choose at least one record." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    let added = 0;
    for (const fileId of ids.data) {
      const r = await row<{ id: string }>(
        q,
        // Each row goes after the table's last, so rows added together keep the order given (they share a created_at).
        `insert into public.review_rows (table_id, workspace_id, matter_id, file_id, file_sha256, added_by, position)
         select t.id, t.workspace_id, t.matter_id, $3, repeat('0', 64), $4,
                coalesce((select max(r.position) + 1 from public.review_rows r where r.table_id = t.id), 0)
         from public.review_tables t
         where t.id = $1 and t.workspace_id = $2
         on conflict (table_id, file_id) do nothing
         returning id`,
        [tableId, v.firm.id, fileId, v.id],
      );
      if (r) added++;
    }
    return added;
  });
  if (error) {
    if (error.code === "23503") return { ok: false, message: "A record was removed from the matter, or this table is no longer yours to see." };
    return refusal(error, "add documents", "A removed record can't be added, and a table has at most 500 documents.");
  }
  revalidatePath(`/review-tables/${tableId}`);
  return { ok: true, added: data };
}

/**
 * Answers a cell, or replaces its answer; an empty answer clears it. The answer comes back as the database kept it
 * (trimmed, yes/no in lower case), with who answered and when; null when cleared.
 */
export async function saveReviewCell(rowId: string, columnId: string, answer: string): Promise<Done<{ cell: ReviewCell | null }>> {
  if (!Id.safeParse(rowId).success || !Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const text = answer.trim();
  if (text.length === 0) {
    const cleared = await clearReviewCell(rowId, columnId);
    return cleared.ok ? { ok: true, cell: null } : cleared;
  }
  if (text.length > 5000) return { ok: false, message: "An answer is up to 5000 characters." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const saved = await q.query(
      `insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer, answered_by)
       select r.id, $2, r.table_id, r.workspace_id, r.matter_id, $3, $4
       from public.review_rows r where r.id = $1 and r.workspace_id = $5
       on conflict (row_id, column_id) do update set answer = excluded.answer
       returning id`,
      [rowId, columnId, text, v.id, v.firm.id],
    );
    return saved.rows.length ? reviewCellOn(q, v.firm.id, rowId, columnId) : null;
  });
  if (error) return closed(error) ?? refusal(error, "save an answer");
  if (!data) return { ok: false, message: GONE };
  return { ok: true, cell: data };
}

/** Clears a cell's answer. */
export async function clearReviewCell(rowId: string, columnId: string): Promise<Done> {
  if (!Id.safeParse(rowId).success || !Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const gone = await rows(q, "delete from public.review_cells where row_id = $1 and column_id = $2 and workspace_id = $3 returning id", [rowId, columnId, v.firm.id]);
    if (gone.length > 0) return "cleared" as const;
    // Nothing went: either there was no answer, or the question has a newer version and its answers are kept.
    const still = await rows(q, "select 1 from public.review_cells where row_id = $1 and column_id = $2 and workspace_id = $3", [rowId, columnId, v.firm.id]);
    return still.length > 0 ? ("kept" as const) : ("cleared" as const);
  });
  if (error) return closed(error) ?? refusal(error, "clear an answer");
  if (data === "kept") return { ok: false, message: REPLACED };
  return { ok: true };
}

/**
 * Makes Spector's suggestion the person's own answer, linked to its passage, or `answer` where they changed it first.
 * `cell` is what the cell says now; `taken` when somebody answered it first, and theirs stays.
 */
export async function acceptReviewSuggestion(id: string, answer: string | null = null): Promise<Done<{ cell: ReviewCell | null; taken: boolean }>> {
  const text = answer === null ? null : z.string().trim().min(1).max(5000).safeParse(answer);
  if (!Id.safeParse(id).success) return { ok: false, message: ASKED_AGAIN };
  if (text && !text.success) return { ok: false, message: "Write an answer of up to 5000 characters." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const at = await row<{ rowId: string; columnId: string }>(
      q,
      `select row_id::text as "rowId", column_id::text as "columnId" from public.review_suggestions where id = $1 and workspace_id = $2`,
      [id, v.firm.id],
    );
    if (!at) return { came: "gone", cell: null };
    const said = await row<{ came: string }>(q, "select public.accept_review_suggestion($1, $2) as came", [id, text?.data ?? null]);
    return { came: said!.came, cell: await reviewCellOn(q, v.firm.id, at.rowId, at.columnId) };
  });
  if (error) return closed(error) ?? refusal(error, "accept a suggestion", "This answer doesn't fit the question.");
  if (data.came === "stale") return { ok: false, message: "The page no longer has this passage. Ask Spector again." };
  if (data.came === "gone") return { ok: false, message: ASKED_AGAIN };
  return { ok: true, cell: data.cell, taken: data.came === "answered" };
}

/** Puts a suggestion aside, so a press on the column doesn't ask for it again; or, with `back`, brings it back. */
export async function dismissReviewSuggestion(id: string, back = false): Promise<Done> {
  if (!Id.safeParse(id).success) return { ok: false, message: ASKED_AGAIN };
  const { data, error } = await tryAsViewer((q) => row<{ done: boolean }>(q, "select public.dismiss_review_suggestion($1, $2) as done", [id, back]));
  if (error) return refusal(error, "dismiss a suggestion");
  return data?.done ? { ok: true } : { ok: false, message: ASKED_AGAIN };
}

/** The pages of a row's record that have text, to link a passage from. */
export async function listSourcePages(rowId: string): Promise<Done<{ pages: SourcePage[] }>> {
  if (!Id.safeParse(rowId).success) return { ok: false, message: GONE };
  const { data, error } = await tryAsViewer((q, v) => sourcePagesOn(q, v.firm.id, rowId));
  if (error) return refusal(error, "list a record's pages");
  return { ok: true, pages: data };
}

const Span = z.object({ pageId: z.uuid(), start: z.number().int().min(0), end: z.number().int().min(1), quote: z.string().min(1).max(5000) });

/**
 * Links a cell's answer to a passage: a span of one page of the row's record, as the Records viewer counts it. The
 * database copies the passage, so a later change to the page shows the source as stale. A null span unlinks it.
 */
export async function linkReviewSource(
  rowId: string,
  columnId: string,
  span: { pageId: string; start: number; end: number; quote: string } | null,
): Promise<Done<{ cell: ReviewCell }>> {
  if (!Id.safeParse(rowId).success || !Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const parsed = span === null ? null : Span.safeParse(span);
  if (parsed && (!parsed.success || parsed.data.end <= parsed.data.start)) return { ok: false, message: "Select the passage on the page." };
  const s = parsed?.success ? parsed.data : null;
  const { data, error } = await tryAsViewer(async (q, v) => {
    if (s) {
      // The words the person selected must be the words the database will copy from those offsets: the browser
      // and the database count some characters differently, and a passage that doesn't agree is never linked.
      const same = await q.query<{ same: boolean }>(
        `select substr(p.text, $2::int + 1, $3::int - $2::int) = $4 as same from public.evidence_pages p where p.id = $1 and p.workspace_id = $5`,
        [s.pageId, s.start, s.end, s.quote, v.firm.id],
      );
      if (same.rows[0] && !same.rows[0].same) return "mismatch" as const;
      // Unlinked first, so linking the same span again copies the passage as it reads now.
      await q.query(
        `update public.review_cells set source_page_id = null, source_start = null, source_end = null
         where row_id = $1 and column_id = $2 and workspace_id = $3 and source_start is not null`,
        [rowId, columnId, v.firm.id],
      );
    }
    const r = await q.query(
      `update public.review_cells set source_page_id = $3, source_start = $4, source_end = $5
       where row_id = $1 and column_id = $2 and workspace_id = $6 returning id`,
      [rowId, columnId, s?.pageId ?? null, s?.start ?? null, s?.end ?? null, v.firm.id],
    );
    return r.rows.length ? reviewCellOn(q, v.firm.id, rowId, columnId) : null;
  });
  if (data === "mismatch") return { ok: false, message: "That passage couldn't be matched to the page's text. Select it again, or a shorter one." };
  if (error) {
    const shut = closed(error);
    if (shut) return shut;
    if (error.code === "23503") return { ok: false, message: "That page isn't on this document any more, or the table is no longer yours to see." };
    return refusal(error, "link a source", "Select a passage with words in it, up to 5000 characters.");
  }
  if (!data) return { ok: false, message: "Answer the cell before linking its source." };
  return { ok: true, cell: data };
}

/** Records a review decision on a cell: reviewed, or needs review (with an optional note). Decisions are never edited. */
export async function decideReviewCell(
  rowId: string,
  columnId: string,
  decision: "reviewed" | "needs_review",
  /** The cell's `seen` mark as the reviewer's screen had it: the decision is on that answer and source, or refused. */
  seen: string,
  note: string | null = null,
): Promise<Done<{ cell: ReviewCell }>> {
  if (!Id.safeParse(rowId).success || !Id.safeParse(columnId).success) return { ok: false, message: GONE };
  if (decision !== "reviewed" && decision !== "needs_review") return { ok: false, message: FAILED };
  const reason = note?.trim() ? note.trim().slice(0, 1000) : null;
  const { data, error } = await tryAsViewer(async (q, v) => {
    // Only an answered cell is reviewed.
    const r = await q.query(
      `insert into public.review_decisions (row_id, column_id, table_id, workspace_id, matter_id, decision, reason, decided_by)
       select r.id, $2, r.table_id, r.workspace_id, r.matter_id, $3, $4, $5 from public.review_rows r
       where r.id = $1 and r.workspace_id = $6
         and exists (select 1 from public.review_cells c where c.row_id = $1 and c.column_id = $2 and ${SEEN} = $7)
       returning id`,
      [rowId, columnId, decision, reason, v.id, v.firm.id, seen],
    );
    return r.rows.length ? reviewCellOn(q, v.firm.id, rowId, columnId) : null;
  });
  if (error) return closed(error) ?? refusal(error, "record a review decision");
  if (!data) return { ok: false, message: "This cell changed after you opened it, or the table is no longer yours to see. Reload and look again." };
  return { ok: true, cell: data };
}

/** Leaves a document out of the table, with why; or brings it back (reason null). Both are kept in the record. */
export async function excludeReviewRow(rowId: string, reason: string | null): Promise<Done> {
  if (!Id.safeParse(rowId).success) return { ok: false, message: GONE };
  const why = reason?.trim() ?? "";
  if (reason !== null && (why.length === 0 || why.length > 1000)) return { ok: false, message: "Say why the document is left out, in up to 1000 characters." };
  const { data, error } = await tryAsViewer((q, v) =>
    rows<{ table_id: string }>(
      q,
      `insert into public.review_decisions (row_id, column_id, table_id, workspace_id, matter_id, decision, reason, decided_by)
       select r.id, null, r.table_id, r.workspace_id, r.matter_id, $2, $3, $4 from public.review_rows r where r.id = $1 and r.workspace_id = $5
       returning table_id`,
      [rowId, reason === null ? "restored" : "excluded", reason === null ? null : why, v.id, v.firm.id],
    ),
  );
  if (error) return refusal(error, reason === null ? "restore a row" : "exclude a row");
  if (data.length === 0) return { ok: false, message: GONE };
  revalidatePath(`/review-tables/${data[0]!.table_id}`);
  return { ok: true };
}
