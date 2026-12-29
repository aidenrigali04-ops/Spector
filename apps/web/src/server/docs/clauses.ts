import "server-only";
import { agreementText, CLAUSE_CATEGORIES, MAX_BODY_BYTES, type ClauseCategory, type VariableValues } from "@spector/core/agreements";
import {
  clauseBlockers,
  clauseForAgreements,
  clauseForDocs,
  clauseFromDocs,
  DOC_SCHEMA,
  isClauseText,
  type ClauseBlocker,
  type DocJSON,
} from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import { row, tryAsViewer } from "@/server/sql";
import { clauseDocsTextsOn, createClauseOn, listClausesOn } from "../agreements/library";
import { mergeValuesOn, type MergeReader } from "./templates";

/*
 * The clause library in a document (Slice 6b): the Agreements' own (server/agreements/library.ts), so a clause saved
 * in either is there in both. Docs reads each as a document's text: what Docs wrote, for one saved from a document,
 * else made from the agreement's (packages/core/src/docs/clauses.ts). Every read and write is the signed-in person's.
 */

/** As many as the Agreements' own picker lists. */
const LIMIT = 50;
/** The longest plain text the database keeps for search. */
const MAX_TEXT = 100_000;

export interface DocClause {
  id: string;
  title: string;
  category: ClauseCategory;
  source: "firm" | "spector";
  /** What goes into the document: whole blocks, its merge fields not yet filled in. */
  blocks: DocJSON[];
  /** The document schema its text was written with: a tab from before it can't take the clause. Null for one from Agreements. */
  schema: number | null;
}

export interface DocClauses {
  clauses: DocClause[];
  /** What this document's client, matter, firm and lawyer fill merge fields with. */
  values: VariableValues;
}

export const ClauseQuery = z.object({
  q: z.string().trim().max(200).default(""),
  category: z.enum(CLAUSE_CATEGORIES).nullable().default(null),
});
export type ClauseQuery = z.infer<typeof ClauseQuery>;

/** The library as this document reads it, or only the clause with this id; null when the document isn't there for this person. */
export async function docClausesOn(q: Queryable, reader: MergeReader, docId: string, query: ClauseQuery & { id?: string }): Promise<DocClauses | null> {
  const doc = await row<{ client_id: string; matter_id: string | null }>(q, "select client_id, matter_id from public.documents where id = $1", [docId]);
  if (!doc) return null;
  const found = await listClausesOn(q, reader, { q: query.q || undefined, category: query.category ?? undefined, id: query.id, limit: LIMIT });
  const written = await clauseDocsTextsOn(q, found.filter((c) => c.from_docs).map((c) => c.id));
  return {
    clauses: found.map(({ id, title, category, source, content }) => {
      const own = written.get(id);
      return { id, title, category, source, blocks: own?.content.content ?? clauseForDocs(content), schema: own?.schema ?? null };
    }),
    values: await mergeValuesOn(q, reader, doc.client_id, doc.matter_id),
  };
}

export async function readDocClauses(docId: string, query: ClauseQuery) {
  return tryAsViewer((q, viewer) => docClausesOn(q, viewer, docId, query));
}

const Draft = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.enum(CLAUSE_CATEGORIES),
  /** The blocks as JSON: what was selected in the document. */
  text: z.string().max(5_000_000),
  schema: z.number().int().positive(),
});

export type ClauseProblem = "invalid" | "empty" | "too_long" | "title_taken" | "outdated" | "unavailable" | "failed" | ClauseBlocker;

/** Saves what was selected in a document as one of the firm's clauses, for Docs and Agreements both. */
export async function saveDocClause(input: unknown): Promise<{ id: string } | { error: ClauseProblem }> {
  const draft = Draft.safeParse(input);
  if (!draft.success) return { error: "invalid" };
  // As a document's save is: a tab from before this build's schema may be missing something it can't show.
  if (draft.data.schema < DOC_SCHEMA) return { error: "outdated" };
  let sent: unknown;
  try {
    sent = JSON.parse(draft.data.text);
  } catch {
    return { error: "invalid" };
  }
  if (!Array.isArray(sent)) return { error: "invalid" };
  const blocker = clauseBlockers(sent)[0];
  if (blocker) return { error: blocker };
  const blocks = clauseFromDocs(sent);
  if (!blocks.length) return { error: "empty" };
  if (!isClauseText(blocks)) return { error: "invalid" };
  const content: DocJSON = { type: "doc", content: blocks };
  const agreement = clauseForAgreements(blocks);
  if (Buffer.byteLength(JSON.stringify(content)) > MAX_BODY_BYTES || agreementText(agreement).length > MAX_TEXT) return { error: "too_long" };
  const { data, error } = await tryAsViewer((q, viewer) =>
    createClauseOn(q, viewer, {
      title: draft.data.title,
      category: draft.data.category,
      content: agreement,
      docs: { content, schema: draft.data.schema },
    }),
  );
  if (!error) return { id: data };
  if (error.code === "23505") return { error: "title_taken" };
  // The columns it's kept in come a few minutes after this code does.
  if (error.code === "42703") return { error: "unavailable" };
  console.error("[spector] Could not save a clause from a document", error);
  return { error: "failed" };
}
