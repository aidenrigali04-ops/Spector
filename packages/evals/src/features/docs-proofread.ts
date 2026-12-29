import { DOC_PROOFREAD_PROMPT_VERSION, proofread, type DocProofreadInput, type StructuredModel } from "@spector/brain";
import { bodyText, proofPart, type DocJSON, type DocProof, type ProofPiece } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Proofreading a document (`packages/brain/src/features/docs/proofread.ts`), on invented documents with slips planted
 * in them. A case passes when every line, with what came back put in, reads as it should: each slip put right, and
 * nothing else touched, and each that a person has to look at by itself says so. The cases are built in `scripts/features/docs-proofread.ts`.
 */
export const DOCS_PROOFREAD_DATASET = "features/docs-proofread.jsonl";

export const DocsProofreadCase = z.object({
  ...caseMeta,
  /** What its slips are, or what in it only looks like one. */
  group: z.string().min(1),
  title: z.string(),
  names: z.array(z.string()),
  /** Its words that no dictionary has. */
  misspelled: z.array(z.string()),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  /** Each paragraph's right readings. One with nothing wrong has the one it came with. */
  right: z.array(z.array(z.string()).min(1)).min(1),
  /** The slips that may only be put right one by one: one real word for another. */
  waits: z.array(z.string()),
});
export type DocsProofreadCase = z.infer<typeof DocsProofreadCase>;

export function loadProofreadCases(dataset: string): DocsProofreadCase[] {
  const { cases, errors } = loadJsonl(dataset, DocsProofreadCase);
  if (errors.length) throw new Error(`${dataset}: ${errors.join("; ")}`);
  return cases;
}
export const loadDocsProofreadCases = () => loadProofreadCases(DOCS_PROOFREAD_DATASET);

export const runDocsProofreadCase = (c: DocsProofreadCase, model: StructuredModel, purpose?: DocProofreadInput["purpose"]): Promise<DocProof> =>
  proofread({ title: c.title, part: proofPart(c.content), words: bodyText(c.content), names: c.names, misspelled: (word) => c.misspelled.includes(word), purpose }, model);

/** A paragraph with its fixes put in, as it reads. */
function fixed(piece: ProofPiece, got: Extract<DocProof, { status: "checked" }>): string {
  const text = got.fixes
    .filter((f) => f.index === piece.index)
    .reduceRight((words, f) => words.slice(0, piece.at.indexOf(f.start)) + f.now + words.slice(piece.at.indexOf(f.end)), piece.text);
  return piece.kept.reduce((words, k) => words.replace(k.mark, k.reads), text);
}

export function scoreDocsProofreadCase(c: DocsProofreadCase, got: DocProof): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "checked") return out(false, `came back ${got.status}`);
  const wrong = proofPart(c.content).pieces.flatMap((piece) => {
    const reads = fixed(piece, got);
    return c.right[piece.index]!.includes(reads) ? [] : [reads];
  });
  const words = (s: string) => s.split(/[^\p{L}'’]+/u);
  const together = got.fixes.filter((f) => !f.look && c.waits.some((w) => words(f.was).includes(w))).map((f) => f.was);
  if (!wrong.length && together.length) return out(false, `may be made without a look: ${together.join(" | ")}`);
  return wrong.length ? out(false, `reads: ${wrong.join(" | ")}`) : out(true, "every slip put right, and nothing else changed");
}

export const docsProofread: FeatureEval = {
  name: "docs-proofread",
  promptVersion: DOC_PROOFREAD_PROMPT_VERSION,
  cases: () => loadDocsProofreadCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreDocsProofreadCase(c, await runDocsProofreadCase(c, model)) })),
};
