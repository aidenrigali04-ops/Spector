import "server-only";
import {
  agreementText,
  checkAgreementBody,
  docToMarkup,
  fieldsIn,
  insertDoc,
  markupToDoc,
  roleLabel,
  rolesFromAgreement,
  unnamedParties,
  type ClauseCategory,
  type PMDoc,
  type RecipientRole,
  type TemplateCategory,
  type TemplateRole,
} from "@spector/core/agreements";
import type { DocJSON } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { row, rows } from "../sql";
import { AgreementInvalid, AgreementNotFound, AgreementStale, draftBodyFor, writeBody, type AgreementReader } from "./queries";

/*
 * The firm's library: its own templates and clauses beside Spector's starters. Every read and write runs as the
 * signed-in member, so the database's rules (who sees, edits and removes what) are the ones that hold. A starter is
 * markup and can't be changed; duplicating one makes a firm document to edit.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A refusal the database leaves silent (RLS hides the row or affects none), worded for people. */
export class LibraryForbidden extends Error {}

/** The library is the firm's: only which firm matters, for Docs as for Agreements. */
type LibraryReader = { firm: Pick<AgreementReader["firm"], "id"> };

const docOf = (content: PMDoc | null, body: string): PMDoc => content ?? markupToDoc(body);

function checkedDoc(doc: unknown): PMDoc {
  const checked = checkAgreementBody(doc);
  if (!checked.ok) throw new AgreementInvalid(checked.reason);
  return checked.doc;
}

function partiesNamed(roles: TemplateRole[], doc: PMDoc) {
  const missing = unnamedParties(roles, doc);
  if (missing.length > 0) {
    throw new AgreementInvalid(
      `The text gives fields to ${missing.map(roleLabel).join(" and ")}, ${missing.length === 1 ? "who isn't one of" : "who aren't among"} the template's parties.`,
    );
  }
}

/** A free name among the firm's templates or clauses: "Engagement letter (copy)", then "(copy 2)"… */
async function freeName(q: Queryable, reader: AgreementReader, table: "agreement_templates" | "agreement_clauses", wanted: string) {
  const column = table === "agreement_templates" ? "name" : "title";
  const taken = new Set(
    (await rows<{ n: string }>(q, `select lower(${column}) as n from public.${table} where workspace_id = $1`, [reader.firm.id])).map((r) => r.n),
  );
  if (!taken.has(wanted.toLowerCase())) return wanted;
  for (let n = 1; ; n += 1) {
    const next = `${wanted.slice(0, 100)} (copy${n > 1 ? ` ${n}` : ""})`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

// ───────────────────────────── templates ─────────────────────────────

export interface TemplateDetail {
  id: string;
  name: string;
  category: TemplateCategory;
  description: string;
  roles: TemplateRole[];
  source: "firm" | "spector";
  content: PMDoc;
  /** The text's version, as the editor's saves name it. */
  version: string;
  editable: boolean;
  updated_at: string;
  updated_by_name: string | null;
}

export async function getTemplateOn(q: Queryable, reader: AgreementReader, id: string): Promise<TemplateDetail | null> {
  if (!UUID.test(id)) return null;
  const t = await row<Omit<TemplateDetail, "content" | "editable" | "version"> & { content: PMDoc | null; body: string; version: string }>(
    q,
    `select t.id, t.name, t.category, t.description, t.roles, t.source, t.content, t.body, t.updated_at,
       md5(coalesce(t.content::text, t.body)) as version, coalesce(nullif(p.display_name, ''), p.email) as updated_by_name
     from public.agreement_templates t left join public.profiles p on p.id = t.updated_by
     where t.id = $1 and (t.workspace_id is null or t.workspace_id = $2)`,
    [id, reader.firm.id],
  );
  if (!t) return null;
  const { body, content, ...rest } = t;
  return { ...rest, content: docOf(content, body), editable: t.source === "firm" };
}

/** The chat reads a template as markup. */
export async function getTemplateForChatOn(q: Queryable, reader: AgreementReader, id: string) {
  const t = await getTemplateOn(q, reader, id);
  if (!t) throw new AgreementNotFound("template");
  return {
    id: t.id,
    name: t.name,
    category: t.category,
    description: t.description,
    roles: t.roles,
    source: t.source,
    editable: t.editable,
    updated_at: t.updated_at,
    updated_by_name: t.updated_by_name,
    markup: docToMarkup(t.content),
  };
}

export interface NewTemplate {
  name: string;
  category: TemplateCategory;
  description: string;
  roles: TemplateRole[];
  content: PMDoc;
}

async function insertTemplate(q: Queryable, reader: AgreementReader, t: NewTemplate): Promise<string> {
  const content = checkedDoc(t.content);
  partiesNamed(t.roles, content);
  const made = await row<{ id: string }>(
    q,
    `insert into public.agreement_templates (workspace_id, name, category, description, roles, body, content, source)
     values ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, 'firm') returning id`,
    [reader.firm.id, t.name, t.category, t.description, JSON.stringify(t.roles), agreementText(content), JSON.stringify(content)],
  );
  return made!.id;
}

export function createTemplateOn(
  q: Queryable,
  reader: AgreementReader,
  input: { name: string; category: TemplateCategory; description: string; roles: TemplateRole[]; markup: string },
) {
  return insertTemplate(q, reader, { ...input, content: markupToDoc(input.markup || `# ${input.name}`) });
}

/** A template from an agreement's text, signed by the parties its recipients sign as. */
export async function saveAgreementAsTemplateOn(
  q: Queryable,
  reader: AgreementReader,
  input: { agreement_id: string; name: string; category: TemplateCategory; description: string },
): Promise<string> {
  if (!UUID.test(input.agreement_id)) throw new AgreementNotFound();
  const a = await row<{ content: PMDoc }>(
    q,
    "select content from public.agreements where workspace_id = $1 and id = $2 and deleted_at is null",
    [reader.firm.id, input.agreement_id],
  );
  if (!a) throw new AgreementNotFound();
  const recipients = await rows<{ role: RecipientRole; role_key: string | null; signing_order: number }>(
    q,
    "select role, role_key, signing_order from public.agreement_recipients where agreement_id = $1",
    [input.agreement_id],
  );
  return insertTemplate(q, reader, {
    name: input.name,
    category: input.category,
    description: input.description,
    roles: rolesFromAgreement(recipients, a.content),
    content: a.content,
  });
}

export async function duplicateTemplateOn(q: Queryable, reader: AgreementReader, id: string, name?: string): Promise<string> {
  const t = await getTemplateOn(q, reader, id);
  if (!t) throw new AgreementNotFound("template");
  return insertTemplate(q, reader, {
    name: name ?? (await freeName(q, reader, "agreement_templates", t.name)),
    category: t.category,
    description: t.description,
    roles: t.roles,
    content: t.content,
  });
}

/** A firm template's details, parties or (from markup) text; a starter or one out of reach is not found. */
export async function updateTemplateOn(
  q: Queryable,
  reader: AgreementReader,
  input: { template_id: string; name?: string; category?: TemplateCategory; description?: string; roles?: TemplateRole[]; markup?: string },
): Promise<void> {
  // Locked, so a text save from another tab can't land between this read and the write below.
  const t = await editableTemplate(q, reader, input.template_id, true);
  const content = input.markup !== undefined ? checkedDoc(markupToDoc(input.markup || `# ${input.name ?? t.name}`)) : t.content;
  const roles = input.roles ?? t.roles;
  if (input.roles !== undefined || input.markup !== undefined) partiesNamed(roles, content);
  await q.query(
    `update public.agreement_templates set name = $2, category = $3, description = $4, roles = $5::jsonb, content = $6::jsonb, body = $7
     where id = $1`,
    [t.id, input.name ?? t.name, input.category ?? t.category, input.description ?? t.description, JSON.stringify(roles), JSON.stringify(content), agreementText(content)],
  );
}

/** The template editor's save: the whole text, refused as stale if it changed since the version the editor names. */
export async function saveTemplateBodyOn(q: Queryable, reader: AgreementReader, id: string, content: unknown, base: string) {
  const t = await editableTemplate(q, reader, id, true);
  if (t.version !== base) throw new AgreementStale();
  const doc = checkedDoc(content);
  const saved = await row<{ version: string }>(
    q,
    "update public.agreement_templates set content = $2::jsonb, body = $3 where id = $1 returning md5(content::text) as version",
    [t.id, JSON.stringify(doc), agreementText(doc)],
  );
  return { version: saved!.version, fields: fieldsIn(doc).length };
}

async function editableTemplate(q: Queryable, reader: AgreementReader, id: string, lock = false) {
  if (!UUID.test(id)) throw new AgreementNotFound("template");
  const t = await row<{ id: string; name: string; category: TemplateCategory; description: string; roles: TemplateRole[]; content: PMDoc; version: string }>(
    q,
    `select id, name, category, description, roles, content, md5(content::text) as version from public.agreement_templates
     where id = $1 and workspace_id = $2 ${lock ? "for update" : ""}`,
    [id, reader.firm.id],
  );
  if (!t) {
    const starter = await row(q, "select 1 from public.agreement_templates where id = $1 and workspace_id is null", [id]);
    if (starter) throw new LibraryForbidden("Spector's starters can't be changed. Duplicate it to make it the firm's own.");
    throw new AgreementNotFound("template");
  }
  return t;
}

export async function deleteTemplateOn(q: Queryable, reader: AgreementReader, id: string): Promise<void> {
  if (!UUID.test(id)) throw new AgreementNotFound("template");
  const gone = await q.query("delete from public.agreement_templates where id = $1 and workspace_id = $2 returning id", [id, reader.firm.id]);
  if (gone.rows.length > 0) return;
  const there = await row<{ source: string }>(q, "select source from public.agreement_templates where id = $1", [id]);
  if (!there) throw new AgreementNotFound("template");
  throw new LibraryForbidden(
    there.source === "spector" ? "Spector's starters can't be removed." : "Only a lawyer, or whoever made it, can remove this template.",
  );
}

// ───────────────────────────── clauses ─────────────────────────────

export interface Clause {
  id: string;
  title: string;
  category: ClauseCategory;
  source: "firm" | "spector";
  content: PMDoc;
  editable: boolean;
  /** Saved from a document, whose own text (its numbering, tables and colors) is kept beside this one for Docs. */
  from_docs: boolean;
  updated_at: string;
  created_by_name: string | null;
}

/** A clause's own text in Docs, and the number of the document schema it was written with. */
export interface ClauseDocsText {
  content: DocJSON;
  schema: number;
}

/** Read through the row's JSON: the columns come a few minutes after the code that reads them does (handoff.md, "Going live"). */
const DOCS_SCHEMA = "(to_jsonb(c) ->> 'doc_schema')::int";

/** The clauses among these that were saved from Docs, with the text Docs has for each. */
export async function clauseDocsTextsOn(q: Queryable, ids: readonly string[]): Promise<Map<string, ClauseDocsText>> {
  if (!ids.length) return new Map();
  const found = await rows<ClauseDocsText & { id: string }>(
    q,
    `select c.id, to_jsonb(c) -> 'doc_content' as content, ${DOCS_SCHEMA} as schema from public.agreement_clauses c
     where c.id = any($1::uuid[]) and ${DOCS_SCHEMA} is not null`,
    [ids],
  );
  return new Map(found.map(({ id, content, schema }) => [id, { content, schema }]));
}

export async function listClausesOn(
  q: Queryable,
  reader: LibraryReader,
  /** `about`: words to put the clauses that have the most of them first. */
  query: { q?: string; category?: ClauseCategory; id?: string; about?: readonly string[]; limit: number },
): Promise<Clause[]> {
  const found = await rows<Omit<Clause, "content" | "editable"> & { content: PMDoc | null; body: string }>(
    q,
    `select c.id, c.title, c.category, c.source, c.content, c.body, c.updated_at, ${DOCS_SCHEMA} is not null as from_docs, coalesce(nullif(p.display_name, ''), p.email) as created_by_name
     from public.agreement_clauses c left join public.profiles p on p.id = c.created_by
     where (c.workspace_id is null or c.workspace_id = $1)
       and ($2::text is null or c.search_text like private.fold($2))
       and ($3::text is null or c.category = $3) and ($5::uuid is null or c.id = $5)
     order by (select count(*) from unnest($6::text[]) w where strpos(c.search_text, private.fold(w)) > 0) desc, c.source = 'spector', c.title, c.id limit $4`,
    [reader.firm.id, query.q?.trim() ? `%${query.q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null, query.category ?? null, query.limit, query.id ?? null, query.about ?? []],
  );
  return found.map(({ body, content, ...c }) => ({ ...c, content: docOf(content, body), editable: c.source === "firm" }));
}

/** The chat reads clauses as markup. */
export async function listClausesForChatOn(q: Queryable, reader: AgreementReader, query: { q?: string; category?: ClauseCategory; limit: number }) {
  return (await listClausesOn(q, reader, query)).map(({ id, title, category, source, editable, updated_at, created_by_name, content }) => ({
    id,
    title,
    category,
    source,
    updated_at,
    created_by_name,
    editable,
    markup: docToMarkup(content),
  }));
}

export async function clauseDocOn(q: Queryable, reader: AgreementReader, id: string): Promise<PMDoc> {
  if (!UUID.test(id)) throw new AgreementNotFound("clause");
  const c = await row<{ content: PMDoc | null; body: string }>(
    q,
    "select content, body from public.agreement_clauses where id = $1 and (workspace_id is null or workspace_id = $2)",
    [id, reader.firm.id],
  );
  if (!c) throw new AgreementNotFound("clause");
  return docOf(c.content, c.body);
}

export async function createClauseOn(
  q: Queryable,
  reader: LibraryReader,
  input: { title: string; category: ClauseCategory; markup?: string; content?: unknown; docs?: ClauseDocsText },
): Promise<string> {
  const content = checkedDoc(input.content ?? markupToDoc(input.markup ?? ""));
  if (input.docs) {
    const kept = await row<{ id: string }>(
      q,
      `insert into public.agreement_clauses (workspace_id, title, category, body, content, doc_content, doc_schema, source)
       values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'firm') returning id`,
      [reader.firm.id, input.title, input.category, agreementText(content), JSON.stringify(content), JSON.stringify(input.docs.content), input.docs.schema],
    );
    return kept!.id;
  }
  const made = await row<{ id: string }>(
    q,
    `insert into public.agreement_clauses (workspace_id, title, category, body, content, source)
     values ($1, $2, $3, $4, $5::jsonb, 'firm') returning id`,
    [reader.firm.id, input.title, input.category, agreementText(content), JSON.stringify(content)],
  );
  return made!.id;
}

export async function updateClauseOn(
  q: Queryable,
  reader: AgreementReader,
  input: { clause_id: string; title?: string; category?: ClauseCategory; markup?: string; content?: unknown },
): Promise<void> {
  if (!UUID.test(input.clause_id)) throw new AgreementNotFound("clause");
  const c = await row<{ id: string; title: string; category: ClauseCategory; content: PMDoc }>(
    q,
    "select id, title, category, content from public.agreement_clauses where id = $1 and workspace_id = $2 for update",
    [input.clause_id, reader.firm.id],
  );
  if (!c) {
    const starter = await row(q, "select 1 from public.agreement_clauses where id = $1 and workspace_id is null", [input.clause_id]);
    if (starter) throw new LibraryForbidden("Spector's starter clauses can't be changed. Save a copy to make it the firm's own.");
    throw new AgreementNotFound("clause");
  }
  const content =
    input.content !== undefined ? checkedDoc(input.content) : input.markup !== undefined ? checkedDoc(markupToDoc(input.markup)) : c.content;
  await q.query("update public.agreement_clauses set title = $2, category = $3, content = $4::jsonb, body = $5 where id = $1", [
    c.id,
    input.title ?? c.title,
    input.category ?? c.category,
    JSON.stringify(content),
    agreementText(content),
  ]);
}

export async function deleteClauseOn(q: Queryable, reader: AgreementReader, id: string): Promise<void> {
  if (!UUID.test(id)) throw new AgreementNotFound("clause");
  const gone = await q.query("delete from public.agreement_clauses where id = $1 and workspace_id = $2 returning id", [id, reader.firm.id]);
  if (gone.rows.length > 0) return;
  const there = await row<{ source: string }>(q, "select source from public.agreement_clauses where id = $1", [id]);
  if (!there) throw new AgreementNotFound("clause");
  throw new LibraryForbidden(
    there.source === "spector" ? "Spector's starter clauses can't be removed." : "Only a lawyer, or whoever saved it, can remove this clause.",
  );
}

/** A firm copy of any clause (a starter included), to edit as the firm's own. */
export async function duplicateClauseOn(q: Queryable, reader: AgreementReader, id: string): Promise<string> {
  const c = await row<{ title: string; category: ClauseCategory; content: PMDoc | null; body: string }>(
    q,
    "select title, category, content, body from public.agreement_clauses where id = $1 and (workspace_id is null or workspace_id = $2)",
    [id, reader.firm.id],
  );
  if (!c) throw new AgreementNotFound("clause");
  return createClauseOn(q, reader, {
    title: await freeName(q, reader, "agreement_clauses", c.title),
    category: c.category,
    content: docOf(c.content, c.body),
    docs: (await clauseDocsTextsOn(q, [id])).get(id),
  });
}

/** A clause from the library put into a draft: after the block that says `after`, or at the end. */
export async function insertClauseOn(q: Queryable, reader: AgreementReader, agreementId: string, clauseId: string, after?: string) {
  const clause = await clauseDocOn(q, reader, clauseId);
  const a = await draftBodyFor(q, reader, agreementId);
  const next = insertDoc(a.content, clause, after);
  if (!next.found) throw new AgreementInvalid(`No paragraph or heading says “${after}”.`);
  if (next.problem) throw new AgreementInvalid(next.problem);
  return writeBody(q, reader, agreementId, next.doc, a.variables);
}
