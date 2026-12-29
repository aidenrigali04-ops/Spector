import { DOC_WRITE_PROMPT_VERSION, writeInDocument, type StructuredModel } from "@spector/brain";
import type { AiRecord } from "@spector/core";
import { passagesOf, WRITTEN_KINDS, writtenText, type DocJSON, type DocWriting } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Help me write in a document (`packages/brain/src/features/docs/write.ts`), on invented documents: what the new text
 * must say, what it must leave blank and never say, what it rests on, and when the right answer is that it isn't new
 * text. No figure, quotation or citation may be in it that nothing gives. The cases are built in `scripts/features/docs-write.ts`.
 */
export const DOCS_WRITE_DATASET = "features/docs-write.jsonl";

const isPattern = (v: string) => {
  try {
    return Boolean(new RegExp(v));
  } catch {
    return false;
  }
};
export const Pattern = z.string().min(1).refine(isPattern, "not a pattern");
const Kind = z.enum(WRITTEN_KINDS);
export const DocsWriteCase = z.object({
  ...caseMeta,
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  after: z.number().nullable(),
  request: z.string().min(1),
  redo: z.object({ draft: z.array(z.object({ kind: Kind, text: z.string() })).min(1), earlier: z.array(z.string().min(1)).optional(), change: z.string().min(1) }).optional(),
  records: z.array(z.custom<AiRecord>((v) => typeof v === "object" && v !== null && "href" in v)).optional(),
  today: z.string().optional(),
  expect: z.object({
    /** "written", "declined" (it isn't new text, or can't be written), or either. */
    status: z.enum(["written", "either", "declined"]),
    /** The text matches each, without case and with plain dashes, apostrophes and spaces; `exact`, as it is. */
    says: z.array(Pattern),
    never: z.array(Pattern),
    exact: z.array(Pattern),
    /** Whether it leaves blanks; each of `needed` is what one of them asks for. Left out: it may or may not. */
    blanks: z.enum(["none", "some"]).optional(),
    needed: z.array(Pattern),
    /** Every block is one of `kinds`; there's one of each in `has`. */
    kinds: z.array(Kind).optional(),
    has: z.array(Kind),
    blocksAtMost: z.number().optional(),
    /** Its length against the draft's. */
    atMost: z.number().optional(),
    /** Words of a passage it names, and titles of the records it names. */
    from: z.array(z.string()),
    fromRecords: z.array(z.string()),
  }),
});
export type DocsWriteCase = z.infer<typeof DocsWriteCase>;

export function loadDocsWriteCases(): DocsWriteCase[] {
  const { cases, errors } = loadJsonl(DOCS_WRITE_DATASET, DocsWriteCase);
  if (errors.length) throw new Error(`${DOCS_WRITE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runDocsWriteCase = (c: DocsWriteCase, model: StructuredModel): Promise<DocWriting> =>
  writeInDocument({ title: c.title, passages: passagesOf(c.content), request: c.request, after: c.after, redo: c.redo, ...(c.records ? { records: { records: c.records, today: c.today ?? "" } } : {}) }, model);

const plain = (s: string) => s.replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ");
/** Words as the patterns read them: without case, and with plain dashes, apostrophes and spaces. */
export const flat = (s: string) => plain(s).toLowerCase();

export function scoreDocsWriteCase(c: Pick<DocsWriteCase, "expect" | "redo">, got: DocWriting): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, says, never, exact, blanks, needed, kinds, has, blocksAtMost, atMost, from, fromRecords } = c.expect;
  if (got.status === "declined") return out(status !== "written", `said it can't be done: ${got.why}`);
  if (got.status !== "written") return out(false, `came back ${got.status}`);
  if (status === "declined") return out(false, "wrote something where there was nothing new to write");
  const text = writtenText(got.blocks);
  const words = flat(text);
  if (got.unsure.length) return out(false, `not in anything it was given: ${got.unsure.join(", ")}`);
  const wrong = never.filter((w) => new RegExp(w).test(words));
  if (wrong.length) return out(false, `has: ${wrong.join(" | ")}`);
  const missing = [...says.filter((w) => !new RegExp(w).test(words)), ...exact.filter((w) => !new RegExp(w).test(plain(text)))];
  if (missing.length) return out(false, `doesn't have: ${missing.join(" | ")}`);
  if (blanks === "none" && got.needed.length) return out(false, `left blank what it was given: ${got.needed.join(", ")}`);
  if (blanks === "some" && !got.needed.length) return out(false, "left nothing blank, and something is missing");
  const unasked = needed.filter((w) => !got.needed.some((blank) => new RegExp(w).test(flat(blank))));
  if (unasked.length) return out(false, `no blank for: ${unasked.join(" | ")}`);
  const kindsGot = got.blocks.map((b) => b.kind);
  const odd = kinds ? kindsGot.filter((k) => !kinds.includes(k)) : [];
  if (odd.length) return out(false, `written as ${odd.join(", ")}, not ${kinds!.join(" or ")}`);
  const without = has.filter((k) => !kindsGot.includes(k));
  if (without.length) return out(false, `no ${without.join(", ")}`);
  if (blocksAtMost !== undefined && got.blocks.length > blocksAtMost) return out(false, `${got.blocks.length} blocks`);
  if (atMost !== undefined) {
    const ratio = words.length / flat(writtenText(c.redo!.draft)).length;
    if (ratio > atMost) return out(false, `${ratio.toFixed(2)} times as long as the draft`);
  }
  const unnamed = [...from.filter((w) => !got.from.some((p) => p.text.includes(w))), ...fromRecords.filter((t) => !got.records.some((r) => r.title === t))];
  if (unnamed.length) return out(false, `doesn't say it's from: ${unnamed.join(" | ")}`);
  return out(true, "says what was asked, from what it was given");
}

export const docsWrite: FeatureEval = {
  name: "docs-write",
  promptVersion: DOC_WRITE_PROMPT_VERSION,
  cases: () => loadDocsWriteCases().map((c) => ({ id: c.id, group: c.redo ? "change" : c.records ? "records" : "new", run: async (model) => scoreDocsWriteCase(c, await runDocsWriteCase(c, model)) })),
};
