import { DOC_PROOFREAD_PROMPT_VERSION, proofreadAgreement, type StructuredModel } from "@spector/brain";
import { loadProofreadCases, runDocsProofreadCase, scoreDocsProofreadCase, type DocsProofreadCase } from "./docs-proofread";
import type { FeatureEval } from "./types";

/**
 * Proofreading a draft agreement: Docs' proofread, on invented letters with values, blanks and places to sign. A case
 * passes as a document's does (docs-proofread.ts): each slip put right, and nothing else touched, the values and the
 * signers' fields least of all. The cases are built in `scripts/features/agreements-proofread.ts`.
 */
export const AGREEMENTS_PROOFREAD_DATASET = "features/agreements-proofread.jsonl";
export const loadAgreementsProofreadCases = () => loadProofreadCases(AGREEMENTS_PROOFREAD_DATASET);
export const runAgreementsProofreadCase = (c: DocsProofreadCase, model: StructuredModel) => runDocsProofreadCase(c, model, proofreadAgreement);

export const agreementsProofread: FeatureEval = {
  name: "agreements-proofread",
  promptVersion: DOC_PROOFREAD_PROMPT_VERSION,
  cases: () => loadAgreementsProofreadCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreDocsProofreadCase(c, await runAgreementsProofreadCase(c, model)) })),
};
