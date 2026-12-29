import "server-only";
import type { DraftLibrary } from "@spector/brain";
import { agreementText } from "@spector/core/agreements";
import { fillMergeFields, mergeFieldLabel, type DocJSON } from "@spector/core/docs";
import type { Queryable, SpectorDb } from "@spector/db";
import { textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { asViewer, row, rows } from "@/server/sql";
import { listClausesOn } from "../agreements/library";
import { docClausesOn } from "./clauses";
import { mergeValuesOn, type MergeReader } from "./templates";

/*
 * What Draft with AI can use word for word (Slice 8, Task 40): the firm's clauses and templates, and Spector's starters
 * after them. The outline is given how each starts, to choose by. What goes into a document comes from here, never from
 * a model, with its merge fields filled from the document's client and matter. Every read is the signed-in person's.
 */

/** The most of each that an outline is given, so the call stays small. The firm's own come first. */
const CLAUSES = 40;
const TEMPLATES = 30;

/** Each with all it says, to look for a name in: an outline is given only how it starts. */
interface Kept {
  clauses: { id: string; title: string; starts: string; says: string }[];
  templates: { id: string; name: string; about: string; says: string }[];
}

async function keptOn(q: Queryable, reader: MergeReader): Promise<Kept> {
  const clauses = await listClausesOn(q, reader, { limit: CLAUSES });
  const templates = await rows<{ id: string; name: string; about: string; says: string }>(
    q,
    `select id, name, coalesce(nullif(description, ''), left(body_text, 200), '') as about, concat_ws(E'\\n', name, description, body_text) as says from public.document_templates
     where (workspace_id is null or workspace_id = $1) and status = 'approved'
     order by workspace_id is null, name, id limit $2`,
    [reader.firm.id, TEMPLATES],
  );
  return {
    clauses: clauses.map(({ id, title, content }) => {
      const starts = agreementText(content);
      return { id, title, starts, says: `${title}\n${starts}` };
    }),
    templates,
  };
}

/**
 * The library for an outline. A clause or a template that names a client who declined AI use, anywhere in it, is left
 * out without a word, as one saved from their document may. When that can't be told, there's no library: the outline is
 * planned without one.
 */
export async function draftLibrary(db: SpectorDb, firmId: string): Promise<DraftLibrary | undefined> {
  const { clauses, templates } = await asViewer(keptOn);
  let naming: Set<string>;
  try {
    naming = await textsNamingWhoDeclinedAi(db, firmId, [...clauses, ...templates].map((k) => k.says), "asClient");
  } catch (err) {
    console.error("[spector] Couldn't look through the library for a draft", err instanceof Error ? err.name : "unknown");
    return undefined;
  }
  return {
    clauses: clauses.filter((c) => !naming.has(c.says)).map(({ id, title, starts }) => ({ id, title, starts })),
    templates: templates.filter((t) => !naming.has(t.says)).map(({ id, name, about }) => ({ id, name, about })),
  };
}

/** Text to put in as it is. `missing`: the merge fields nothing on file fills, by name. */
export interface KeptText {
  content: DocJSON;
  missing: string[];
}

const filled = (content: DocJSON, values: Parameters<typeof fillMergeFields>[1]): KeptText => {
  const { content: text, missing } = fillMergeFields(content, values);
  return { content: text, missing: missing.map(mergeFieldLabel) };
};

/** A clause of the library as it goes into this document; null when it's no longer there. */
export async function draftClauseOn(q: Queryable, reader: MergeReader, docId: string, clauseId: string): Promise<KeptText | null> {
  const found = await docClausesOn(q, reader, docId, { q: "", category: null, id: clauseId });
  const clause = found?.clauses[0];
  return found && clause ? filled({ type: "doc", content: clause.blocks }, found.values) : null;
}

/** A template as a document made from it starts, for this document's client and matter; null when it's no longer there. */
export async function draftTemplateOn(q: Queryable, reader: MergeReader, docId: string, templateId: string): Promise<KeptText | null> {
  const found = await row<{ content: DocJSON; client_id: string; matter_id: string | null }>(
    q,
    `select t.content, d.client_id, d.matter_id from public.document_templates t, public.documents d
     where t.id = $1 and (t.workspace_id is null or t.workspace_id = $2) and t.status = 'approved' and d.id = $3`,
    [templateId, reader.firm.id, docId],
  );
  return found ? filled(found.content, await mergeValuesOn(q, reader, found.client_id, found.matter_id)) : null;
}
