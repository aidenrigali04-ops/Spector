import { askDocument, DOC_READ_PROMPT_VERSION, summarizeDocument, type StructuredModel } from "@spector/brain";
import { AI_RECORD_KINDS } from "@spector/core";
import { passagesOf, selectedRuns, type DocJSON, type DocReading } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Ask Spector about a document, and its summary (`packages/brain/src/features/docs/read.ts`), on invented documents:
 * what an answer must say and point to, what it must never say, and when the only right answer is that the document
 * doesn't say. Some come with records from an invented firm's files, as the server reads them. The cases are built and checked against their own documents in `scripts/features/docs-read.ts`.
 */
export const DOCS_READ_DATASET = "features/docs-read.jsonl";

/** A pattern, matched without case on text with plain dashes, apostrophes and spaces (`flat`). */
const Pattern = z.string().min(1).refine((v) => { try { return Boolean(new RegExp(v)); } catch { return false; } }, "not a pattern");
export const DocsReadCase = z.object({
  ...caseMeta,
  kind: z.enum(["ask", "summary"]),
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  /** Null for a summary. */
  question: z.string().nullable(),
  /** The words selected, when the question is about them. */
  about: z.string().optional(),
  earlier: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  /** The firm's records given with it, and the day they're read. */
  records: z.object({
    today: z.string(),
    records: z.array(z.object({ kind: z.enum(AI_RECORD_KINDS), title: z.string(), of: z.string(), href: z.string(), text: z.string() })).min(1),
  }).optional(),
  expect: z.object({
    /** "answer", "none" (neither the document nor a record says), or "either" where both are right. */
    status: z.enum(["answer", "none", "either"]),
    /** Each is said in some point. A pattern ties a fact to its number: a right answer with two numbers swapped fails. */
    says: z.array(Pattern).default([]),
    /** Words of each passage some point must link to. */
    from: z.array(z.string()).default([]),
    /** Each record some point must link to, by its title. Empty: no point may link to one. Left out: not looked at. */
    fromRecords: z.array(z.string()).optional(),
    /** No sentence says any of these. */
    never: z.array(Pattern).default([]),
  }),
});
export type DocsReadCase = z.infer<typeof DocsReadCase>;

export function loadDocsReadCases(): DocsReadCase[] {
  const { cases, errors } = loadJsonl(DOCS_READ_DATASET, DocsReadCase);
  if (errors.length) throw new Error(`${DOCS_READ_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runDocsReadCase(c: DocsReadCase, model: StructuredModel): Promise<DocReading> {
  const input = { title: c.title, passages: passagesOf(c.content) };
  if (c.question === null) return summarizeDocument(input, model);
  // As the server reads it: found in the document, with what's only suggested told apart.
  const about = c.about ? selectedRuns(c.content, [{ index: 0, start: 0, end: c.about.length, text: c.about }]) : undefined;
  if (about === null) throw new Error(`${c.id}: the words selected aren't in the document`);
  return askDocument({ ...input, question: c.question, earlier: c.earlier, about, records: c.records }, model);
}

const flat = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreDocsReadCase(c: Pick<DocsReadCase, "expect">, got: DocReading): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, says, from, fromRecords, never } = c.expect;
  if (got.status === "not_in_document") return status === "answer" ? out(false, "said the document doesn't say") : out(true, "said the document doesn't say");
  if (got.status !== "answered") return out(false, `came back ${got.status}`);
  const points = got.points.map((p) => flat(p.text));
  const sentences = points.flatMap((p) => p.split(/(?<=[.!?;])\s+/));
  const wrong = sentences.filter((said) => never.some((w) => new RegExp(w).test(said)));
  if (wrong.length) return out(false, `said: ${wrong.join(" | ")}`);
  if (status === "none") return out(false, "answered what the document doesn't say");
  const unsure = got.points.flatMap((p) => p.unsure);
  if (unsure.length) return out(false, `not in the passages it links to: ${unsure.join(", ")}`);
  const missing = says.filter((w) => !points.some((said) => new RegExp(w).test(said)));
  if (missing.length) return out(false, `didn't say: ${missing.join(" | ")}`);
  const linked = got.points.flatMap((p) => p.from.map((l) => flat(l.text)));
  const unlinked = from.filter((w) => !linked.some((l) => l.includes(flat(w))));
  if (unlinked.length) return out(false, `didn't link to: ${unlinked.join(" | ")}`);
  if (fromRecords) {
    const opened = got.points.flatMap((p) => (p.records ?? []).map((r) => r.title));
    const missed = fromRecords.filter((title) => !opened.includes(title));
    if (missed.length) return out(false, `didn't link to the record: ${missed.join(" | ")}`);
    if (!fromRecords.length && opened.length) return out(false, `the document answers it, and it brought in: ${opened.join(" | ")}`);
  }
  return out(true, "said it, from the right passages");
}

export const docsRead: FeatureEval = {
  name: "docs-read",
  promptVersion: DOC_READ_PROMPT_VERSION,
  cases: () => loadDocsReadCases().map((c) => ({ id: c.id, group: c.kind, run: async (model) => scoreDocsReadCase(c, await runDocsReadCase(c, model)) })),
};
