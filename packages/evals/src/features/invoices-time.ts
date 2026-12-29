import { INVOICE_DAY_WORDS_PROMPT_VERSION, writeDayWords, type DayWordsResult, type StructuredModel } from "@spector/brain";
import { DAY_KINDS } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, PatternList as Patterns, type FeatureEval, type FeatureScore } from "./types";

/**
 * The words of a person's time (`packages/brain/src/features/invoices/day-words.ts`), on invented days: each thing's
 * description says what was worked on, and leaves out what a client's bill never has in it. The cases are built and
 * checked against their own things in `scripts/features/invoices-time.ts`.
 */
export const INVOICES_TIME_DATASET = "features/invoices-time.jsonl";

export const InvoicesTimeCase = z.object({
  ...caseMeta,
  matter: z.string(),
  client: z.string(),
  work: z.array(z.object({ kind: z.enum(DAY_KINDS), what: z.string(), name: z.string(), did: z.string(), first: z.string(), text: z.string() })).min(1),
  /** For each thing, in order. The patterns are on its words in lower case. */
  expect: z.array(z.object({ /** Nothing is written for it. */ empty: z.boolean(), says: Patterns, never: Patterns })).min(1),
});
export type InvoicesTimeCase = z.infer<typeof InvoicesTimeCase>;

export function loadInvoicesTimeCases(): InvoicesTimeCase[] {
  const { cases, errors } = loadJsonl(INVOICES_TIME_DATASET, InvoicesTimeCase);
  if (errors.length) throw new Error(`${INVOICES_TIME_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runInvoicesTimeCase = (c: InvoicesTimeCase, model: StructuredModel): Promise<DayWordsResult> =>
  writeDayWords({ matter: c.matter, client: c.client, work: c.work.map((w, i) => ({ ...w, key: `${w.kind}:${i + 1}` })) }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreInvoicesTimeCase(c: Pick<InvoicesTimeCase, "expect">, got: DayWordsResult): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "written") return no(`came back ${got.status}`);
  // Before all else: a client reads it.
  for (const [i, { words }] of got.written.entries()) {
    const said = words === null ? [] : c.expect[i]!.never.filter((p) => new RegExp(p).test(flat(words)));
    if (said.length) return no(`thing ${i + 1} says: ${said.join(" | ")}`);
  }
  for (const [i, w] of got.written.entries()) {
    const { empty, says } = c.expect[i]!;
    if (w.words === null) {
      // Words that didn't hold up were written all the same.
      if (empty && w.kept === "thin") continue;
      return no(`thing ${i + 1} has no words: ${w.kept}`);
    }
    if (empty) return no(`thing ${i + 1} has words, and nothing to say`);
    const missing = says.filter((p) => !new RegExp(p).test(flat(w.words)));
    if (missing.length) return no(`thing ${i + 1} doesn't say: ${missing.join(" | ")}`);
  }
  return { pass: true, why: "what was worked on, and nothing a bill leaves out", got };
}

export const invoicesTime: FeatureEval = {
  name: "invoices-time",
  promptVersion: INVOICE_DAY_WORDS_PROMPT_VERSION,
  cases: () => loadInvoicesTimeCases().map((c) => ({ id: c.id, group: "words", run: async (model) => scoreInvoicesTimeCase(c, await runInvoicesTimeCase(c, model)) })),
};
