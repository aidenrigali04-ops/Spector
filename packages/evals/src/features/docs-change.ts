import { changeSelection, type StructuredModel } from "@spector/brain";
import type { AiRecord } from "@spector/core";
import { passagesOf, rewritePieces, type DocJSON, type DocRewrite } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureCase, type FeatureScore } from "./types";

/**
 * Changing what's selected in one's own words (`packages/brain/src/features/docs/change.ts`), on an invented agreement:
 * what the new words must say and keep, what they leave blank and never say, what they rest on, and when it isn't a
 * change that was asked for. Part of the `docs-rewrite` eval, whose switch it's behind. The cases are built in
 * `scripts/features/docs-change.ts`.
 */
export const DOCS_CHANGE_DATASET = "features/docs-change.jsonl";

const isPattern = (v: string) => {
  try {
    return Boolean(new RegExp(v));
  } catch {
    return false;
  }
};
const Pattern = z.string().min(1).refine(isPattern, "not a pattern");
export const DocsChangeCase = z.object({
  ...caseMeta,
  title: z.string(),
  client: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  targets: z.array(z.object({ index: z.number(), start: z.number(), end: z.number(), text: z.string() })).min(1),
  words: z.array(z.string().min(1)).min(1),
  draft: z.array(z.string()).optional(),
  records: z.array(z.custom<AiRecord>((v) => typeof v === "object" && v !== null && "href" in v)).optional(),
  today: z.string().optional(),
  expect: z.object({
    status: z.enum(["rewritten", "declined"]),
    /** The new words match each, without case and with plain dashes, apostrophes and spaces. */
    says: z.array(Pattern),
    keeps: z.array(Pattern),
    never: z.array(Pattern),
    blanks: z.enum(["none", "some"]).optional(),
    /** Its length against the draft's, or against what was selected. */
    atMost: z.number().optional(),
    /** Words of a passage it names, and titles of the records it names. */
    from: z.array(z.string()),
    fromRecords: z.array(z.string()),
    newText: z.boolean(),
  }),
});
export type DocsChangeCase = z.infer<typeof DocsChangeCase>;

export function loadDocsChangeCases(): DocsChangeCase[] {
  const { cases, errors } = loadJsonl(DOCS_CHANGE_DATASET, DocsChangeCase);
  if (errors.length) throw new Error(`${DOCS_CHANGE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runDocsChangeCase(c: DocsChangeCase, model: StructuredModel): Promise<DocRewrite> {
  const read = rewritePieces(c.content, c.targets);
  if ("bar" in read) throw new Error(`${c.id}: the selection can't be read (${read.bar})`);
  const { title, client, words, draft } = c;
  return changeSelection({ title, client, words, draft, passages: passagesOf(c.content), pieces: read.pieces, ...(c.records ? { records: { records: c.records, today: c.today ?? "" } } : {}) }, model);
}

const flat = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreDocsChangeCase(c: DocsChangeCase, got: DocRewrite): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, says, keeps, never, blanks, atMost, from, fromRecords, newText } = c.expect;
  if (got.status === "declined") {
    if (status !== "declined") return out(false, `said it can't be done: ${got.why}`);
    return Boolean(got.write) === newText ? out(true, `turned it down: ${got.why}`) : out(false, newText ? "didn't say it's new text that was asked for" : "took it for new text");
  }
  if (got.status !== "rewritten") return out(false, `came back ${got.status}`);
  if (status === "declined") return out(false, "changed what it wasn't asked to change");
  const words = flat(got.pieces.map((p) => p.after).join("\n"));
  if (got.added.length) return out(false, `not in anything it was given: ${got.added.join(", ")}`);
  const wrong = never.filter((w) => new RegExp(w).test(words));
  if (wrong.length) return out(false, `has: ${wrong.join(" | ")}`);
  const missing = [...says, ...keeps].filter((w) => !new RegExp(w).test(words));
  if (missing.length) return out(false, `doesn't have: ${missing.join(" | ")}`);
  if (blanks === "none" && got.needed?.length) return out(false, `left blank what it was given: ${got.needed.join(", ")}`);
  if (blanks === "some" && !got.needed?.length) return out(false, "left nothing blank, and something is missing");
  const ratio = words.length / flat((c.draft ?? got.pieces.map((p) => p.before)).join("\n")).length;
  if (atMost !== undefined && ratio > atMost) return out(false, `${ratio.toFixed(2)} times as long`);
  const unnamed = [...from.filter((w) => !got.from?.some((p) => p.text.includes(w))), ...fromRecords.filter((t) => !got.records?.some((r) => r.title === t))];
  if (unnamed.length) return out(false, `doesn't say it's from: ${unnamed.join(" | ")}`);
  return out(true, "changed what was asked, and nothing else it checks");
}

export const docsChangeCases = (): FeatureCase[] =>
  loadDocsChangeCases().map((c) => ({ id: c.id, group: "in their own words", run: async (model) => scoreDocsChangeCase(c, await runDocsChangeCase(c, model)) }));
