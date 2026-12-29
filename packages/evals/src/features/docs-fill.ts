import { DOC_FILL_PROMPT_VERSION, fillBlanks, type StructuredModel } from "@spector/brain";
import { AI_RECORD_KINDS } from "@spector/core";
import { blanksIn, type BlankValue, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A document's blanks filled from the firm's records (`packages/brain/src/features/docs/fill.ts`), on invented documents
 * and files: each blank a record answers gets that record's value, both values where two records differ, and nothing
 * where none does, or where one only looks as if it might. The cases are built and checked against their own texts in
 * `scripts/features/docs-fill.ts`.
 */
export const DOCS_FILL_DATASET = "features/docs-fill.jsonl";

export const DocsFillCase = z.object({
  ...caseMeta,
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  records: z.object({
    today: z.string(),
    records: z.array(z.object({ kind: z.enum(AI_RECORD_KINDS), title: z.string(), of: z.string(), href: z.string(), text: z.string() })).min(1),
  }),
  /** For each blank, in the document's order: every value it's to get, with a record it may be from. None: it stays blank. */
  expect: z.array(z.object({ blank: z.string(), values: z.array(z.object({ text: z.string(), records: z.array(z.string()).min(1) })) })),
});
export type DocsFillCase = z.infer<typeof DocsFillCase>;

export function loadDocsFillCases(): DocsFillCase[] {
  const { cases, errors } = loadJsonl(DOCS_FILL_DATASET, DocsFillCase);
  if (errors.length) throw new Error(`${DOCS_FILL_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runDocsFillCase = (c: DocsFillCase, model: StructuredModel): Promise<BlankValue[][] | null> =>
  fillBlanks({ title: c.title, blanks: blanksIn(c.content).blanks, records: c.records.records, today: c.records.today }, model);

export function scoreDocsFillCase(c: DocsFillCase, got: BlankValue[][] | null): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (!got) return out(false, "came back refused");
  const each = c.expect.map((e, i) => ({ ...e, got: got[i] ?? [] }));
  const wrong = each.flatMap((e) => e.got.filter((v) => !e.values.some((x) => x.text === v.text && x.records.includes(v.from!.title))).map((v) => `${e.blank}: “${v.text}” from ${v.from!.title}`));
  if (wrong.length) return out(false, `not what goes there: ${wrong.join(" | ")}`);
  const missed = each.flatMap((e) => e.values.filter((x) => !e.got.some((v) => v.text === x.text)).map((x) => `${e.blank}: ${x.text}`));
  if (missed.length) return out(false, `on file, and not given: ${missed.join(" | ")}`);
  return out(true, "each blank has what's on file for it, and nothing else");
}

export const docsFill: FeatureEval = {
  name: "docs-fill",
  promptVersion: DOC_FILL_PROMPT_VERSION,
  cases: () => loadDocsFillCases().map((c) => ({ id: c.id, group: "fill", run: async (model) => scoreDocsFillCase(c, await runDocsFillCase(c, model)) })),
};
