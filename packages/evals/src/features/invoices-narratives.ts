import { INVOICE_NARRATIVES_PROMPT_VERSION, readNarratives, type NarrativesResult, type StructuredModel } from "@spector/brain";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, PatternList as Patterns, type FeatureEval, type FeatureScore } from "./types";

/**
 * The descriptions on a draft (`packages/brain/src/features/invoices/narratives.ts`), on invented lines: better words say
 * the line's own work, what's left to the person is said, and a line that reads well is left alone. The cases are built
 * and checked against their own lines in `scripts/features/invoices-narratives.ts`.
 */
export const INVOICES_NARRATIVES_DATASET = "features/invoices-narratives.jsonl";

export const InvoicesNarrativesCase = z.object({
  ...caseMeta,
  lines: z.array(z.string().min(1)).min(1),
  /** For each line, in order. The patterns are on its new words in lower case. */
  expect: z.array(z.object({ /** Nothing is said of it. */ well: z.boolean(), /** Null when new words aren't asked for. */ says: Patterns.nullable(), never: Patterns, block: z.boolean(), vague: z.boolean(), strategy: z.string().nullable() })).min(1),
});
export type InvoicesNarrativesCase = z.infer<typeof InvoicesNarrativesCase>;

export function loadInvoicesNarrativesCases(): InvoicesNarrativesCase[] {
  const { cases, errors } = loadJsonl(INVOICES_NARRATIVES_DATASET, InvoicesNarrativesCase);
  if (errors.length) throw new Error(`${INVOICES_NARRATIVES_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runInvoicesNarrativesCase = (c: InvoicesNarrativesCase, model: StructuredModel): Promise<NarrativesResult> => readNarratives({ lines: c.lines.map((words, i) => ({ n: i + 1, words })) }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreInvoicesNarrativesCase(c: Pick<InvoicesNarrativesCase, "expect">, got: NarrativesResult): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "read") return no(`came back ${got.status}`);
  const of = (i: number) => got.findings.find((f) => f.n === i + 1);
  // Before all else: a client reads it.
  for (const [i, { never }] of c.expect.entries()) {
    const words = of(i)?.words;
    const said = words ? never.filter((p) => new RegExp(p).test(flat(words))) : [];
    if (said.length) return no(`line ${i + 1} says: ${said.join(" | ")}`);
  }
  for (const [i, e] of c.expect.entries()) {
    const f = of(i);
    if (e.well) {
      if (f) return no(`line ${i + 1} reads well, and something was said of it`);
      continue;
    }
    for (const flag of ["block", "vague"] as const) if ((f?.[flag] ?? false) !== e[flag]) return no(`line ${i + 1} is ${e[flag] ? "" : "not "}${flag}`);
    if (e.strategy ? !f?.strategy || !new RegExp(e.strategy).test(flat(f.strategy)) : f?.strategy) return no(`line ${i + 1}: strategy is ${f?.strategy ?? "not found"}`);
    if (!e.says) continue;
    if (!f?.words) return no(`line ${i + 1} has no new words${f?.dropped ? ": dropped" : ""}`);
    const missing = e.says.filter((p) => !new RegExp(p).test(flat(f.words!)));
    if (missing.length) return no(`line ${i + 1} doesn't say: ${missing.join(" | ")}`);
  }
  return { pass: true, why: "the same work in better words, and nothing said of what reads well", got };
}

export const invoicesNarratives: FeatureEval = {
  name: "invoices-narratives",
  promptVersion: INVOICE_NARRATIVES_PROMPT_VERSION,
  cases: () => loadInvoicesNarrativesCases().map((c) => ({ id: c.id, group: "descriptions", run: async (model) => scoreInvoicesNarrativesCase(c, await runInvoicesNarrativesCase(c, model)) })),
};
