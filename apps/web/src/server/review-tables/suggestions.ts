import "server-only";
import { TABLE_FILL_PROMPT_VERSION, type TableFound, type TablePage, type TableQuestion } from "@spector/brain";
import { TABLE_FILL_READ_MAX } from "@spector/core";
import type { Queryable, SpectorDb } from "@spector/db";
import type { AnswerType } from "@/lib/review-tables";
import { textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { row, rows } from "@/server/sql";
import { CURRENT, PERSON } from "./queries";

/*
 * Spector's suggested answers in a review table: what's read for them, and how they're kept
 * (supabase/migrations/20261228001588_review_suggestions.sql). None of them is an answer: a cell is only ever what a
 * person wrote or accepted, and nothing that counts or exports answers reads these.
 */

/** A suggestion that stands beside an empty cell, or that Spector found nothing for it. */
export interface ReviewSuggestion {
  id: string;
  rowId: string;
  columnId: string;
  /** `cleared`: an accepted answer that somebody took out again. `asked`: being read for the first time. */
  status: "asked" | "suggested" | "not_found" | "dismissed" | "cleared";
  answer: string | null;
  source: { pageNo: number; start: number; end: number; quote: string; /** The reading of the page's text it's in. */ revision: number; /** The page's text was typed in by a person. */ typed: boolean } | null;
  /** Pages that answer it differently. */
  otherPages: number[];
  pagesRead: number[];
  pagesPoor: number[];
  pagesTotal: number;
  askedByName: string;
  askedAt: string;
  /** Somebody's press is reading the document for it now. */
  reading: boolean;
  /** The document's text has changed since: a press on the column asks again. */
  outdated: boolean;
}

/** The suggestions beside empty cells, of those that `which` picks. */
const suggestionsWhere = (which: string) => `with s as materialized (
       select x.* from public.review_suggestions x
       join public.review_columns c on c.id = x.column_id and ${CURRENT("c")}
       where ${which}
         and not exists (select 1 from public.review_cells a where a.row_id = x.row_id and a.column_id = x.column_id)
         -- A first reading that nobody finished is nothing.
         and (x.status <> 'asked' or x.claimed_at > now() - interval '10 minutes')
     ),
     -- Each document's pages as they are now, once a document: as claim_review_questions has them.
     stamps as (
       select f.file_id, md5(coalesce(string_agg(p.page_no || ':' || p.text_revision, ',' order by p.page_no), '')) as stamp
       from (select distinct file_id from s where status = 'not_found') f
       left join public.evidence_pages p on p.file_id = f.file_id
       group by f.file_id
     )
     select s.id::text as id, s.row_id::text as "rowId", s.column_id::text as "columnId",
       case s.status when 'accepted' then 'cleared' else s.status end as status, s.answer,
       case when s.source_quote is not null then json_build_object(
         'pageNo', s.source_page_no, 'start', s.source_start, 'end', s.source_end, 'quote', s.source_quote, 'revision', s.source_revision, 'typed', s.source_quality = 'typed') end as source,
       s.other_pages as "otherPages", s.pages_read as "pagesRead", s.pages_poor as "pagesPoor", s.pages_total as "pagesTotal",
       ${PERSON("s.asked_by")} as "askedByName", s.asked_at as "askedAt",
       s.claim is not null and s.claimed_at > now() - interval '10 minutes' as reading,
       case s.status
         when 'suggested' then not exists (select 1 from public.evidence_pages p where p.id = s.source_page_id and p.text_revision = s.source_revision)
         when 'not_found' then s.read_stamp is distinct from (select n.stamp from stamps n where n.file_id = s.file_id)
         else false
       end as outdated
     from s`;

/** The suggestions beside a table's empty cells. */
export const suggestionsOn = (q: Queryable, firmId: string, tableId: string): Promise<ReviewSuggestion[]> =>
  rows<ReviewSuggestion>(q, suggestionsWhere("x.table_id = $1 and x.workspace_id = $2"), [tableId, firmId]);

/** Those of one document's cells. */
export const suggestionsForOn = (q: Queryable, firmId: string, rowId: string, columnIds: readonly string[]): Promise<ReviewSuggestion[]> =>
  rows<ReviewSuggestion>(q, suggestionsWhere("x.row_id = $1 and x.column_id = any($2::uuid[]) and x.workspace_id = $3"), [rowId, columnIds, firmId]);

export interface DocumentToFill {
  matterId: string;
  clientId: string;
  fileId: string;
  name: string;
  /** Those of the questions asked for that the table asks now. */
  questions: (TableQuestion & { id: string })[];
}

/** One document of a table, and the questions to ask of it; null when it's missing, behind a wall or on a deleted matter. */
export async function documentToFillOn(q: Queryable, firmId: string, tableId: string, rowId: string, columnIds: readonly string[]): Promise<DocumentToFill | null> {
  const found = await row<Omit<DocumentToFill, "questions">>(
    q,
    `select r.matter_id::text as "matterId", m.client_id::text as "clientId", f.id::text as "fileId", f.name
     from public.review_rows r join public.evidence_files f on f.id = r.file_id join public.matters m on m.id = r.matter_id
     where r.id = $1 and r.table_id = $2 and r.workspace_id = $3 and m.deleted_at is null`,
    [rowId, tableId, firmId],
  );
  if (!found) return null;
  const questions = await rows<{ id: string; question: string; type: AnswerType; choices: string[] | null }>(
    q,
    `select c.id::text as id, c.question, c.answer_type as type, c.choices from public.review_columns c
     where c.table_id = $1 and c.id = any($2::uuid[]) and ${CURRENT("c")} order by c.position, c.created_at`,
    [tableId, columnIds],
  );
  return { ...found, questions };
}

export interface FilePage extends TablePage {
  id: string;
  revision: number;
}

/**
 * A document's first pages, as many as one reading takes, and how many it has. Null for a record that isn't read to its
 * end: the pages stored so far would pass for all there are.
 */
export async function pagesToFillFromOn(q: Queryable, firmId: string, fileId: string): Promise<{ pages: FilePage[]; total: number } | null> {
  if (!(await row(q, "select 1 from public.evidence_files where id = $1 and workspace_id = $2 and status = 'ready' and removed_at is null", [fileId, firmId]))) return null;
  const pages = await rows<FilePage & { total: number }>(
    q,
    `select x.id, x."pageNo", x.text, x.quality, x.revision, x.total from (
       select p.id::text as id, p.page_no as "pageNo", p.text, p.quality, p.text_revision as revision, count(*) over ()::int as total,
              sum(length(p.text)) over (order by p.page_no) as upto
       from public.evidence_pages p
       where p.file_id = $1 and p.workspace_id = $2
     ) x where x.upto <= $3 order by x."pageNo"`,
    [fileId, firmId, TABLE_FILL_READ_MAX],
  );
  return { pages: pages.map(({ id, pageNo, text, quality, revision }) => ({ id, pageNo, text, quality, revision })), total: pages[0]?.total ?? 0 };
}

/** The questions this press may ask of the document: those nobody has answered, is asking now, or has a suggestion for. */
export async function claimQuestionsOn(q: Queryable, claim: string, rowId: string, columnIds: readonly string[], again: boolean): Promise<Set<string>> {
  const got = await rows<{ id: string }>(q, "select claimed::text as id from public.claim_review_questions($1, $2::uuid[], $3, $4) as claimed", [rowId, columnIds, claim, again]);
  return new Set(got.map((c) => c.id));
}

export const releaseClaim = (db: SpectorDb, claim: string): Promise<unknown> => db.asServer((q) => q.query("select private.release_review_questions($1)", [claim]));

/** Keeps what was found, and gives up the questions whose answers didn't hold up. Says which were kept. */
export async function saveSuggestions(
  db: SpectorDb,
  claim: string,
  read: { given: readonly FilePage[]; read: number[]; poor: number[]; total: number },
  found: readonly { column: string; found: TableFound }[],
): Promise<Set<string>> {
  const answers = found.flatMap(({ column, found: f }) => {
    if (f.status === "unchecked") return [];
    if (f.status === "not_found") return [{ column }];
    const { answer, pageNo, start, end, others } = f.answer;
    const page = read.given.find((p) => p.pageNo === pageNo)!;
    return [{ column, answer, page: page.id, revision: page.revision, start, end, quote: page.text.slice(start, end), others }];
  });
  const kept = await db.asServer((q) =>
    rows<{ id: string }>(q, "select kept::text as id from private.save_review_suggestions($1, $2, $3::int[], $4::int[], $5, $6::jsonb) as kept", [
      claim, TABLE_FILL_PROMPT_VERSION, read.read, read.poor, read.total, JSON.stringify(answers),
    ]),
  );
  return new Set(kept.map((k) => k.id));
}

/**
 * Whether a model may be given a document, and which of the questions: none that names a client who declined AI use,
 * whoever's matter it's on. When that can't be looked up, nothing is given. It's said only as "wasn't read".
 */
export async function mayBeRead(db: SpectorDb, firmId: string, document: { name: string; pages: readonly TablePage[] }, questions: readonly TableQuestion[]): Promise<{ document: boolean; questions: boolean[] }> {
  const says = [document.name, ...document.pages.map((p) => p.text)].join("\n");
  const asks = questions.map((q) => [q.question, ...(q.choices ?? [])].join("\n"));
  try {
    const naming = await textsNamingWhoDeclinedAi(db, firmId, [says, ...asks], "asClient");
    return { document: !naming.has(says), questions: asks.map((a) => !naming.has(a)) };
  } catch (err) {
    console.error("[spector] Couldn't look up whether a document may be read", (err as Error)?.name);
    return { document: false, questions: asks.map(() => false) };
  }
}
