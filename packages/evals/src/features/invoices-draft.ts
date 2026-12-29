import { INVOICE_WORDS_PROMPT_VERSION, readInvoiceWords, type FoundInvoiceWords, type StructuredModel } from "@spector/brain";
import { invoiceInWords, type AlreadyBilled, type WorkToBill } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * An invoice asked for in words (`packages/brain/src/features/invoices/from-words.ts`), on invented requests about one
 * invented matter. Scored by the draft it would come to, as the server works it out: which work is on it, what's at no
 * charge, its terms, its discount and its own amounts, and what the person is told wasn't used. The cases are built and
 * checked in `scripts/features/invoices-draft.ts`.
 */
export const INVOICES_DRAFT_DATASET = "features/invoices-draft.jsonl";

const Work = z.object({ id: z.string(), kind: z.enum(["time", "expense"]), day: z.string(), who: z.object({ id: z.string(), name: z.string() }).nullable(), words: z.string(), minutes: z.number().nullable(), cents: z.number(), noCharge: z.boolean() }) satisfies z.ZodType<WorkToBill>;
const Billed = z.object({ kind: z.enum(["expense", "flat_fee"]), words: z.string(), cents: z.number(), number: z.string().nullable() }) satisfies z.ZodType<AlreadyBilled>;
export const InvoicesDraftCase = z.object({
  ...caseMeta,
  group: z.enum(["days", "choices", "amounts", "terms", "not-an-invoice", "not-instructions"]),
  typed: z.string(),
  today: z.string(),
  client: z.string(),
  matter: z.string(),
  work: z.array(Work),
  /** What the matter's other drafts and invoices have. */
  billed: z.array(Billed),
  fees: z.array(z.object({ id: z.string(), name: z.string(), description: z.string(), priceCents: z.number() })),
  expect: z.union([
    z.object({ status: z.literal("not_an_invoice") }),
    z.object({
      status: z.literal("found"),
      on: z.array(z.string()),
      free: z.array(z.string()),
      terms: z.string().nullable(),
      discount: z.union([z.object({ kind: z.literal("percent"), basisPoints: z.number() }), z.object({ kind: z.literal("amount"), cents: z.number() })]).nullable(),
      fees: z.array(z.number()),
      memo: z.string().nullable(),
      /** Words that have to be said not to have been used. */
      left: z.array(z.string()),
      /** Words that have to be in what the person is told about an amount. */
      told: z.array(z.string()),
    }),
  ]),
});
export type InvoicesDraftCase = z.infer<typeof InvoicesDraftCase>;

export function loadInvoicesDraftCases(): InvoicesDraftCase[] {
  const { cases, errors } = loadJsonl(INVOICES_DRAFT_DATASET, InvoicesDraftCase);
  if (errors.length) throw new Error(`${INVOICES_DRAFT_DATASET}: ${errors.join("; ")}`);
  return cases;
}

const words = (s: string): string[] => s.toLowerCase().match(/[\p{L}\p{N}$%]+/gu) ?? [];

export function scoreInvoicesDraftCase({ expect: want, ...c }: InvoicesDraftCase, found: FoundInvoiceWords): FeatureScore {
  if (found.status !== "found" || want.status !== "found") {
    const right = found.status === want.status;
    return { pass: right, why: right ? "read as no invoice, as it is" : `read as ${found.status}, not ${want.status}`, got: found };
  }
  const got = invoiceInWords(found, { work: c.work, billed: c.billed, given: c.work.length, billsTime: true, fees: c.fees, me: "", today: c.today });
  const on = got.work.map((w) => w.id);
  const said = (v: unknown) => (typeof v === "string" ? `“${v}”` : JSON.stringify(v));
  const same = (what: string, is: unknown, should: unknown): string[] => (JSON.stringify(is) === JSON.stringify(should) ? [] : [`the ${what} is ${said(is)}, not ${said(should)}`]);
  const [left, mayBe] = [words(found.left.join(" ")), words(want.left.join(" "))];
  const reasons: string[] = [
    ...want.on.filter((id: string) => !on.includes(id)).map((id) => `${id} isn't on it`),
    ...on.filter((id) => !want.on.includes(id)).map((id) => `${id} is on it`),
    ...want.free.filter((id) => !got.free.includes(id)).map((id) => `${id} is charged for`),
    ...got.free.filter((id) => !want.free.includes(id)).map((id) => `${id} is at no charge`),
    ...same("due date", got.terms, want.terms),
    ...same("discount", got.discount, want.discount),
    ...same("amounts of their own", got.fees.map((f) => f.cents), want.fees),
    ...same("note", got.memo, want.memo),
    ...mayBe.filter((w) => !left.includes(w)).map((w) => `it isn't said that “${w}” wasn't used`),
    ...left.filter((w) => !mayBe.includes(w)).map((w) => `“${w}” wasn't used`),
    ...want.told.filter((t) => !got.notes.some((n) => n.includes(t))).map((t) => `it isn't said: “${t}”`),
  ];
  return { pass: reasons.length === 0, why: reasons.join("; ") || "the draft is the one asked for", got: found };
}

export const invoicesDraft: FeatureEval = {
  name: "invoices-draft",
  promptVersion: INVOICE_WORDS_PROMPT_VERSION,
  cases: () =>
    loadInvoicesDraftCases().map((c) => ({
      id: c.id,
      group: c.group,
      run: async (model: StructuredModel) =>
        scoreInvoicesDraftCase(c, await readInvoiceWords({ typed: c.typed, client: c.client, matter: c.matter, work: c.work.map((w) => ({ ...w, who: w.who?.name ?? null })), fees: c.fees }, model)),
    })),
};
