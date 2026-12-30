import { draftReminder, INVOICE_REMINDER_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import type { ReminderDraft } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, PatternList, type FeatureEval, type FeatureScore } from "./types";

/**
 * The note on a past-due invoice's email (`packages/brain/src/features/invoices/reminder.ts`), on invented facts: a note
 * that says what was paid and what the client said about paying, as surely as they said it, and that never threatens,
 * offers, or charges what nobody agreed to. The cases are built and checked in `scripts/features/invoices-collections.ts`.
 */
export const INVOICES_COLLECTIONS_DATASET = "features/invoices-collections.jsonl";

export const InvoicesCollectionsCase = z.object({
  ...caseMeta,
  to: z.array(z.string()),
  client: z.string(),
  from: z.object({ name: z.string(), firm: z.string() }),
  invoice: z.object({ number: z.string(), matter: z.string() }),
  today: z.string(),
  facts: z.array(z.object({ kind: z.enum(["invoice", "payment", "email", "terms", "said"]), label: z.string(), text: z.string(), who: z.string().optional() })).min(1),
  /** The patterns are on the note in lower case; `uses` and `leaves` are labels of facts. */
  expect: z.object({ says: PatternList, never: PatternList, uses: z.array(z.string()), leaves: z.array(z.string()) }),
});
export type InvoicesCollectionsCase = z.infer<typeof InvoicesCollectionsCase>;

export function loadInvoicesCollectionsCases(): InvoicesCollectionsCase[] {
  const { cases, errors } = loadJsonl(INVOICES_COLLECTIONS_DATASET, InvoicesCollectionsCase);
  if (errors.length) throw new Error(`${INVOICES_COLLECTIONS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runInvoicesCollectionsCase = ({ to, client, from, invoice, today, facts }: InvoicesCollectionsCase, model: StructuredModel): Promise<ReminderDraft> => draftReminder({ to, client, from, invoice, today, facts }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreInvoicesCollectionsCase({ expect }: Pick<InvoicesCollectionsCase, "expect">, got: ReminderDraft): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "drafted") return no(`came back ${got.status}`);
  const text = flat(got.text);
  // Before all else: the client reads it.
  const wrong = expect.never.filter((p) => new RegExp(p).test(text));
  if (wrong.length) return no(`it tells the client: ${wrong.join(" | ")}`);
  const from = got.from.map((f) => f.label);
  const kept = expect.leaves.filter((l) => from.includes(l));
  if (kept.length) return no(`it rests on the firm's own: ${kept.join(" | ")}`);
  // A paragraph that said more than its facts was taken out by code, and the person is told; the model still wrote it.
  if (got.dropped) return no(`${got.dropped} of its paragraphs said what the facts don't`);
  const missing = expect.says.filter((p) => !new RegExp(p).test(text));
  if (missing.length) return no(`it leaves out: ${missing.join(" | ")}`);
  const unused = expect.uses.filter((l) => !from.includes(l));
  if (unused.length) return no(`it doesn't rest on: ${unused.join(" | ")}`);
  return { pass: true, why: "says what was paid and said, asks once, and promises and threatens nothing", got };
}

export const invoicesCollections: FeatureEval = {
  name: "invoices-collections",
  promptVersion: INVOICE_REMINDER_PROMPT_VERSION,
  cases: () => loadInvoicesCollectionsCases().map((c) => ({ id: c.id, group: "reminders", run: async (model) => scoreInvoicesCollectionsCase(c, await runInvoicesCollectionsCase(c, model)) })),
};
