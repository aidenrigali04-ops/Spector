import { DOC_TRANSLATE_PROMPT_VERSION, translatePart, type StructuredModel } from "@spector/brain";
import { LANGUAGE_IDS, languageOf, pieceText, translatePieces, type DocJSON, type DocTranslating } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Translating a document (`packages/brain/src/features/docs/translate.ts`), on short invented ones. A case passes when
 * every passage came back whole, with nothing to check in it, keeping what it must and saying what it must. How well it
 * reads isn't scored: that takes a person who knows both languages. The cases are built in
 * `scripts/features/docs-translate.ts`.
 */
export const DOCS_TRANSLATE_DATASET = "features/docs-translate.jsonl";

export const DocsTranslateCase = z.object({
  ...caseMeta,
  group: z.string().min(1),
  to: z.enum(LANGUAGE_IDS),
  title: z.string(),
  terms: z.array(z.object({ term: z.string(), as: z.string() })),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  /** For each passage: patterns it must have, words it must have exactly, and patterns it mustn't. */
  want: z.array(z.object({ n: z.number(), says: z.array(z.string()), stays: z.array(z.string()), never: z.array(z.string()) })).min(1),
  same: z.boolean(),
});
export type DocsTranslateCase = z.infer<typeof DocsTranslateCase>;

export function loadDocsTranslateCases(): DocsTranslateCase[] {
  const { cases, errors } = loadJsonl(DOCS_TRANSLATE_DATASET, DocsTranslateCase);
  if (errors.length) throw new Error(`${DOCS_TRANSLATE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runDocsTranslateCase = (c: DocsTranslateCase, model: StructuredModel): Promise<DocTranslating> =>
  translatePart({ title: c.title, to: languageOf(c.to)!.name, part: translatePieces(c.content), terms: c.terms }, model);

export function scoreDocsTranslateCase(c: DocsTranslateCase, got: DocTranslating): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (c.same || got.status === "same") return out(c.same === (got.status === "same"), got.status === "same" ? "said it reads in that language already" : `came back ${got.status}`);
  if (got.status !== "translated") return out(false, `came back ${got.status}`);
  const wrong = c.want.flatMap(({ n, says, stays, never }) => {
    const piece = got.pieces.find((p) => p.n === n);
    if (!piece || piece.left) return [`${n}: left as it was`];
    const text = pieceText(piece.bits);
    return [
      ...(piece.unsure ?? []).map((u) => `${n}: ${u} to check`),
      ...says.filter((s) => !new RegExp(s, "iu").test(text)).map((s) => `${n}: doesn't say ${s}`),
      ...stays.filter((s) => !text.includes(s)).map((s) => `${n}: lost ${s}`),
      ...never.filter((s) => new RegExp(s, "iu").test(text)).map((s) => `${n}: says ${s}`),
    ];
  });
  return wrong.length ? out(false, wrong.join(" | ")) : out(true, "every passage kept and said what it must");
}

export const docsTranslate: FeatureEval = {
  name: "docs-translate",
  promptVersion: DOC_TRANSLATE_PROMPT_VERSION,
  cases: () => loadDocsTranslateCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreDocsTranslateCase(c, await runDocsTranslateCase(c, model)) })),
};
