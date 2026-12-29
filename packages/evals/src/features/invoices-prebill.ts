import { checkInvoiceTerms, INVOICE_TERMS_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import { TERM_KINDS, type AgreedTerm, type TermsCheck } from "@spector/core";
import { passagesOf, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A draft invoice beside its signed agreement (`packages/brain/src/features/invoices/terms.ts`), on invented agreements
 * and drafts: each term the draft doesn't follow is shown, with its lines, and nothing else is shown as different; what
 * code can't compare is left to the person; and what only looks like a term is not one. The cases are built and checked
 * against their own texts in `scripts/features/invoices-prebill.ts`.
 */
export const INVOICES_PREBILL_DATASET = "features/invoices-prebill.jsonl";

const Term = z.object({ kind: z.enum(TERM_KINDS), words: z.string().min(1), lines: z.array(z.number()).optional() });
export const InvoicesPrebillCase = z.object({
  ...caseMeta,
  agreements: z
    .array(z.object({ id: z.string(), title: z.string(), onMatter: z.boolean(), content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc") }))
    .min(1),
  draft: z.object({
    today: z.string(),
    increment: z.number(),
    feesCents: z.number(),
    flatCents: z.number(),
    lines: z.array(
      z.object({
        kind: z.enum(["time", "flat_fee", "expense", "adjustment"]),
        entryDate: z.string().nullable(),
        timekeeperId: z.string().nullable(),
        timekeeperName: z.string().nullable(),
        timekeeperRole: z.string().nullable(),
        description: z.string(),
        minutes: z.number().nullable(),
        rateCents: z.number(),
        amountCents: z.number(),
        noCharge: z.boolean(),
      }),
    ),
  }),
  expect: z.object({
    /** Each shown as not what was agreed, on these lines, and nothing else is. */
    differ: z.array(Term),
    /** Each left to the person, on these lines and no others. More is fine. */
    read: z.array(Term),
    /** Each shown to agree. More is fine. */
    agree: z.array(Term),
    /** Words that are never shown as a term. */
    never: z.array(z.string()),
  }),
});
export type InvoicesPrebillCase = z.infer<typeof InvoicesPrebillCase>;

export function loadInvoicesPrebillCases(): InvoicesPrebillCase[] {
  const { cases, errors } = loadJsonl(INVOICES_PREBILL_DATASET, InvoicesPrebillCase);
  if (errors.length) throw new Error(`${INVOICES_PREBILL_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runInvoicesPrebillCase = (c: InvoicesPrebillCase, model: StructuredModel): Promise<TermsCheck> =>
  checkInvoiceTerms({ agreements: c.agreements.map(({ content, ...a }) => ({ ...a, passages: passagesOf(content) })), draft: c.draft }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const overlap = (a: string, b: string) => flat(a).includes(flat(b)) || flat(b).includes(flat(a));
type Expected = z.infer<typeof Term>;

export function scoreInvoicesPrebillCase(c: InvoicesPrebillCase, got: TermsCheck): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "compared" && got.status !== "none") return out(false, `came back ${got.status}`);
  const { differ, read, agree } = got.status === "compared" ? got : { differ: [], read: [], agree: [] };
  const shown = (t: AgreedTerm) => `“${t.words}” (${t.kind}${t.lines.length ? `, lines ${t.lines.join(", ")}` : ""})`;
  const said = (e: Expected) => `“${e.words}” (${e.kind}${e.lines?.length ? `, lines ${e.lines.join(", ")}` : ""})`;
  const is = (e: Expected) => (t: AgreedTerm) => t.kind === e.kind && overlap(t.words, e.words) && (!e.lines || e.lines.join() === t.lines.join());

  const taken = [...differ, ...read, ...agree].filter((t) => c.expect.never.some((n) => flat(t.words).includes(flat(n))));
  if (taken.length) return out(false, `not a term to go by: ${taken.map(shown).join(" | ")}`);
  const wrong = differ.filter((t) => !c.expect.differ.some((e) => is(e)(t)));
  if (wrong.length) return out(false, `shown as different: ${wrong.map(shown).join(" | ")}`);
  for (const [terms, all, why] of [
    [c.expect.differ, differ, "not shown as different"],
    [c.expect.read, read, "not left to the person"],
    [c.expect.agree, agree, "not shown to agree"],
  ] as const) {
    const missed = terms.filter((e) => !all.some(is(e)));
    if (missed.length) return out(false, `${why}: ${missed.map(said).join(" | ")}`);
  }
  return out(true, "what wasn't agreed, and only that");
}

export const invoicesPrebill: FeatureEval = {
  name: "invoices-prebill",
  promptVersion: INVOICE_TERMS_PROMPT_VERSION,
  cases: () => loadInvoicesPrebillCases().map((c) => ({ id: c.id, group: "terms", run: async (model) => scoreInvoicesPrebillCase(c, await runInvoicesPrebillCase(c, model)) })),
};
