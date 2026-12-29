import { AGREEMENT_REWORD_PROMPT_VERSION, rewordAgreement, type StructuredModel } from "@spector/brain";
import { readableBody, standInsOf, type PMDoc } from "@spector/core/agreements";
import { passagesOf, REWRITE_STYLES, rewritePieces, type DocJSON, type DocRewrite } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsChangeCase, scoreDocsChangeCase } from "./docs-change";
import type { FeatureEval, FeatureScore } from "./types";

/**
 * Rewording part of a draft agreement (`packages/brain/src/features/agreements/reword.ts`), on an invented engagement
 * letter: what the new words must say and keep, what they leave blank and never say, and what isn't done at all (signing
 * for someone, saying it's enforceable). The scoring is a change's in Docs. The cases are built in
 * `scripts/features/agreements-reword.ts`.
 */
export const AGREEMENTS_REWORD_DATASET = "features/agreements-reword.jsonl";

export const AgreementsRewordCase = DocsChangeCase.omit({ content: true, words: true }).extend({
  /** Its text as the draft holds it, with what its variables and its signers' fields read as. */
  body: z.custom<PMDoc>((v) => typeof v === "object" && v !== null && (v as PMDoc).type === "doc"),
  values: z.record(z.string(), z.string()),
  roles: z.record(z.string(), z.string()),
  /** One of the menu's ways, or null for their own words. */
  style: z.enum(REWRITE_STYLES).nullable(),
  words: z.array(z.string().min(1)),
}).refine((c) => (c.style === null) === c.words.length > 0, "one of the menu's ways, or their own words");
export type AgreementsRewordCase = z.infer<typeof AgreementsRewordCase>;

export function loadAgreementsRewordCases(): AgreementsRewordCase[] {
  const { cases, errors } = loadJsonl(AGREEMENTS_REWORD_DATASET, AgreementsRewordCase);
  if (errors.length) throw new Error(`${AGREEMENTS_REWORD_DATASET}: ${errors.join("; ")}`);
  return cases;
}

const contentOf = (c: AgreementsRewordCase) => readableBody(c.body, c.values, c.roles) as DocJSON;

export function runAgreementsRewordCase(c: AgreementsRewordCase, model: StructuredModel): Promise<DocRewrite> {
  const content = contentOf(c);
  const read = rewritePieces(content, c.targets);
  if ("bar" in read) throw new Error(`${c.id}: the selection can't be read (${read.bar})`);
  const { title, client, style, words, draft, records, today } = c;
  return rewordAgreement(
    { title, client, style, words, draft, stands: standInsOf(c.body, c.values, c.roles), passages: passagesOf(content), pieces: read.pieces, ...(records ? { records: { records, today: today ?? "" } } : {}) },
    model,
  );
}

export const scoreAgreementsRewordCase = (c: AgreementsRewordCase, got: DocRewrite): FeatureScore => scoreDocsChangeCase({ ...c, content: contentOf(c), words: c.words }, got);

export const agreementsReword: FeatureEval = {
  name: "agreements-reword",
  promptVersion: AGREEMENT_REWORD_PROMPT_VERSION,
  cases: () => loadAgreementsRewordCases().map((c) => ({ id: c.id, group: c.style ?? "in their own words", run: async (model) => scoreAgreementsRewordCase(c, await runAgreementsRewordCase(c, model)) })),
};
