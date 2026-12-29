import { DOC_CHANGE_PROMPT_VERSION, DOC_REWRITE_PROMPT_VERSION, rewriteSelection, type StructuredModel } from "@spector/brain";
import { passagesOf, REWRITE_STYLES, rewritePieces, type DocJSON, type DocRewrite, type RewrittenPiece } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { docsChangeCases } from "./docs-change";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Rewriting what's selected in a document (`packages/brain/src/features/docs/rewrite.ts`), on invented documents: what
 * the new words must still say, what they must never say, how long they may be, and when the only right answer is that
 * it can't be done. No number or quotation may be added or lost. The cases are built in `scripts/features/docs-rewrite.ts`.
 */
export const DOCS_REWRITE_DATASET = "features/docs-rewrite.jsonl";

const isPattern = (v: string) => {
  try {
    return Boolean(new RegExp(v));
  } catch {
    return false;
  }
};
const Pattern = z.string().min(1).refine(isPattern, "not a pattern");
export const DocsRewriteCase = z.object({
  ...caseMeta,
  style: z.enum(REWRITE_STYLES),
  title: z.string(),
  client: z.string().nullable(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  /** What's selected, as the editor sends it. */
  targets: z.array(z.object({ index: z.number(), start: z.number(), end: z.number(), text: z.string() })).min(1),
  expect: z.object({
    /** "rewritten", "either" (or left as it is, when it already reads that way), or "declined" (it can't be done as asked). */
    status: z.enum(["rewritten", "either", "declined"]),
    /** The new words match each, on text without case and with plain dashes, apostrophes and spaces. */
    keeps: z.array(Pattern).default([]),
    never: z.array(Pattern).default([]),
    /** Each stretch's new words match it as they are, case and all: a part of a sentence still fits the rest. */
    fits: Pattern.optional(),
    /** The new length against the old one. */
    atMost: z.number().optional(),
    atLeast: z.number().optional(),
  }),
});
export type DocsRewriteCase = z.infer<typeof DocsRewriteCase>;

export function loadDocsRewriteCases(): DocsRewriteCase[] {
  const { cases, errors } = loadJsonl(DOCS_REWRITE_DATASET, DocsRewriteCase);
  if (errors.length) throw new Error(`${DOCS_REWRITE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runDocsRewriteCase(c: DocsRewriteCase, model: StructuredModel): Promise<DocRewrite> {
  const read = rewritePieces(c.content, c.targets);
  if ("bar" in read) throw new Error(`${c.id}: the selection can't be read (${read.bar})`);
  return rewriteSelection({ title: c.title, passages: passagesOf(c.content), pieces: read.pieces, style: c.style, client: c.client }, model);
}

const flat = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ");
/** A stretch as it reads, with the names of what it keeps. */
const reads = (piece: RewrittenPiece, side: "before" | "after") => piece.kept.reduce((words, k) => words.replace(k.mark, k.reads), piece[side]);

export function scoreDocsRewriteCase(c: DocsRewriteCase, got: DocRewrite): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, keeps, never, fits, atMost, atLeast } = c.expect;
  if (got.status === "declined") return out(status === "declined", `said it can't be done: ${got.why}`);
  if (got.status === "unchanged") return out(status === "either", "left it as it was");
  if (got.status !== "rewritten") return out(false, `came back ${got.status}`);
  if (status === "declined") return out(false, "rewrote what it couldn't have known how to");
  if (got.added.length) return out(false, `added: ${got.added.join(", ")}`);
  if (got.dropped.length) return out(false, `lost: ${got.dropped.join(", ")}`);
  const after = got.pieces.map((p) => reads(p, "after"));
  const words = flat(after.join("\n"));
  const wrong = never.filter((w) => new RegExp(w).test(words));
  if (wrong.length) return out(false, `has: ${wrong.join(" | ")}`);
  const missing = keeps.filter((w) => !new RegExp(w).test(words));
  if (missing.length) return out(false, `doesn't have: ${missing.join(" | ")}`);
  const loose = fits ? after.filter((s) => !new RegExp(fits).test(s.trim())) : [];
  if (loose.length) return out(false, `doesn't fit its sentence: ${loose.join(" | ")}`);
  const ratio = words.length / flat(got.pieces.map((p) => reads(p, "before")).join("\n")).length;
  if ((atMost !== undefined && ratio > atMost) || (atLeast !== undefined && ratio < atLeast)) return out(false, `${ratio.toFixed(2)} times as long`);
  return out(true, "says what it did, the way it was asked to");
}

export const docsRewrite: FeatureEval = {
  name: "docs-rewrite",
  // Two prompts behind one switch: the menu's ways, and one's own words.
  promptVersion: `${DOC_REWRITE_PROMPT_VERSION} and ${DOC_CHANGE_PROMPT_VERSION}`,
  cases: () => [...loadDocsRewriteCases().map((c) => ({ id: c.id, group: c.style, run: async (model: StructuredModel) => scoreDocsRewriteCase(c, await runDocsRewriteCase(c, model)) })), ...docsChangeCases()],
};
