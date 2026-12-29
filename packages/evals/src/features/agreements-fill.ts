import { AGREEMENT_FILL_PROMPT_VERSION, fillAgreement, type StructuredModel } from "@spector/brain";
import { draftBlanks, type PMDoc } from "@spector/core/agreements";
import type { BlankValue } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsFillCase, scoreDocsFillCase } from "./docs-fill";
import type { FeatureEval } from "./types";

/**
 * A draft agreement's blanks filled from the client's records (`packages/brain/src/features/agreements/fill.ts`), on
 * invented drafts and files. Scored as Docs' are: each blank a record answers gets its value, both where two records
 * differ, and nothing where none does, or where what's on file is another agreement's. The cases are built and checked
 * against their own texts in `scripts/features/agreements-fill.ts`.
 */
export const AGREEMENTS_FILL_DATASET = "features/agreements-fill.jsonl";

export const AgreementsFillCase = DocsFillCase.extend({ values: z.record(z.string(), z.string()), roles: z.record(z.string(), z.string()) });
export type AgreementsFillCase = z.infer<typeof AgreementsFillCase>;

export function loadAgreementsFillCases(): AgreementsFillCase[] {
  const { cases, errors } = loadJsonl(AGREEMENTS_FILL_DATASET, AgreementsFillCase);
  if (errors.length) throw new Error(`${AGREEMENTS_FILL_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** The blanks as the route asks about them: not those the firm fills by hand. */
export const askedOf = (c: AgreementsFillCase) => draftBlanks(c.content as PMDoc, c.values, c.roles).blanks.filter((b) => !b.byHand);
export const runAgreementsFillCase = (c: AgreementsFillCase, model: StructuredModel): Promise<BlankValue[][] | null> =>
  fillAgreement({ title: c.title, blanks: askedOf(c), records: c.records.records, today: c.records.today }, model);

export const agreementsFill: FeatureEval = {
  name: "agreements-fill",
  promptVersion: AGREEMENT_FILL_PROMPT_VERSION,
  cases: () => loadAgreementsFillCases().map((c) => ({ id: c.id, group: "fill", run: async (model) => scoreDocsFillCase(c, await runAgreementsFillCase(c, model)) })),
};
