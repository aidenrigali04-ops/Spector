"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ANSWER_TYPES } from "@/lib/review-tables";
import { addableRecordsOn, type AddableRecord, type ReviewCell } from "@/server/review-tables/queries";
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
  if (error.code === "23503" || error.code === "42501") return { ok: false, message: GONE };
  if (error.code === "23514") return { ok: false, message: fits ?? error.message };
  console.error(`[spector] Could not ${what}`, error.code, error.message);
  return { ok: false, message: FAILED };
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
        `insert into public.review_rows (table_id, workspace_id, matter_id, file_id, file_sha256, added_by)
         select t.id, t.workspace_id, t.matter_id, $3, repeat('0', 64), $4 from public.review_tables t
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
    // Top level, not inside rows(): Postgres takes a data-modifying WITH only there.
    const r = await q.query<{ j: ReviewCell }>(
      `with c as (
         insert into public.review_cells (row_id, column_id, table_id, workspace_id, matter_id, answer, answered_by)
         select r.id, $2, r.table_id, r.workspace_id, r.matter_id, $3, $4
         from public.review_rows r where r.id = $1 and r.workspace_id = $5
         on conflict (row_id, column_id) do update set answer = excluded.answer, answered_by = excluded.answered_by
         returning row_id, column_id, answer, answered_by, answered_at
       )
       select json_build_object(
         'rowId', row_id, 'columnId', column_id, 'answer', answer,
         'answeredByName', coalesce(nullif((select p.display_name from public.profiles p where p.id = answered_by), ''), 'Former member'),
         'answeredAt', answered_at) as j
       from c`,
      [rowId, columnId, text, v.id, v.firm.id],
    );
    return r.rows[0]?.j ?? null;
  });
  if (error) return refusal(error, "save an answer");
  if (!data) return { ok: false, message: GONE };
  return { ok: true, cell: data };
}

/** Clears a cell's answer. */
export async function clearReviewCell(rowId: string, columnId: string): Promise<Done> {
  if (!Id.safeParse(rowId).success || !Id.safeParse(columnId).success) return { ok: false, message: GONE };
  const { error } = await tryAsViewer((q, v) =>
    rows(q, "delete from public.review_cells where row_id = $1 and column_id = $2 and workspace_id = $3 returning id", [rowId, columnId, v.firm.id]),
  );
  if (error) return refusal(error, "clear an answer");
  return { ok: true };
}
