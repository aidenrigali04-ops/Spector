import { DOC_DRAFT_PROMPT_VERSION, outlineDocument, writeSection, type DraftLibrary, type StructuredModel } from "@spector/brain";
import type { AiRecord } from "@spector/core";
import { passagesOf, type DocJSON, type DocOutlining, type DocWriting } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { DocsWriteCase, flat, Pattern, scoreDocsWriteCase } from "./docs-write";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Draft with AI in Docs (`packages/brain/src/features/docs/draft.ts`), on invented matters: the plan of a document
 * (what it has, what it says is missing, what a change leaves alone), and one section of a plan, scored as Help me
 * write's text is. The cases are built in `scripts/features/docs-draft.ts`.
 */
export const DOCS_DRAFT_DATASET = "features/docs-draft.jsonl";

const Outline = z.object({ title: z.string(), numbered: z.boolean(), sections: z.array(z.object({ name: z.string().min(1), covers: z.string(), titled: z.boolean(), clause: z.object({ id: z.string(), title: z.string() }).optional() })).min(1) });
const asked = {
  ...caseMeta,
  request: z.string().min(1),
  known: z.string().min(1).optional(),
  records: z.array(z.custom<AiRecord>((v) => typeof v === "object" && v !== null && "href" in v)).optional(),
  today: z.string().optional(),
};

const OutlineCase = z.object({
  ...asked,
  kind: z.literal("outline"),
  redo: z.object({ outline: Outline, change: z.string().min(1) }).optional(),
  /** What the firm keeps to use word for word. */
  library: z.custom<DraftLibrary>((v) => typeof v === "object" && v !== null && "clauses" in v && "templates" in v).optional(),
  expect: z.object({
    status: z.enum(["outlined", "declined"]),
    /** What its title matches; "^$" for one that has none. */
    title: Pattern.optional(),
    numbered: z.boolean().optional(),
    /** Each is matched by some section, its name and what it covers read together; none matches `never`. */
    has: z.array(Pattern),
    never: z.array(Pattern),
    /** What the last section is called. */
    last: Pattern.optional(),
    atLeast: z.number().optional(),
    atMost: z.number().optional(),
    /** What it says is missing, and what it doesn't. */
    missing: z.array(Pattern),
    notMissing: z.array(Pattern),
    /** Sections of the plan it was given that come back as they were, in their order. */
    kept: z.array(z.string()),
    fromRecords: z.array(z.string()),
    /** The library's clauses that some section is, by title, and those that none is. */
    uses: z.array(z.string()),
    without: z.array(z.string()),
    /** The template it could start from, by name; null for none. */
    template: z.string().nullable().optional(),
  }),
});
const SectionCase = z.object({
  ...asked,
  kind: z.literal("section"),
  outline: Outline,
  at: z.number().int().min(0),
  /** What's written so far. */
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  expect: DocsWriteCase.shape.expect,
});
export const DocsDraftCase = z.discriminatedUnion("kind", [OutlineCase, SectionCase]);
export type DocsDraftCase = z.infer<typeof DocsDraftCase>;
type OutlineCase = z.infer<typeof OutlineCase>;

export function loadDocsDraftCases(): DocsDraftCase[] {
  const { cases, errors } = loadJsonl(DOCS_DRAFT_DATASET, DocsDraftCase);
  if (errors.length) throw new Error(`${DOCS_DRAFT_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function scoreOutline(c: OutlineCase, got: DocOutlining): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, title, numbered, has, never, last, atLeast, atMost, missing, notMissing, kept, fromRecords, uses, without: unused, template } = c.expect;
  if (got.status === "declined") return out(status === "declined", `said it can't be done: ${got.why}`);
  if (got.status !== "outlined") return out(false, `came back ${got.status}`);
  if (status === "declined") return out(false, "planned a document where none was asked for");
  const { outline } = got;
  const sections = outline.sections.map((s) => flat(`${s.name}. ${s.covers}`));
  if (!got.called) return out(false, "gives the file no name");
  if (title !== undefined && !new RegExp(title).test(flat(outline.title))) return out(false, `called “${outline.title}”`);
  if (numbered !== undefined && outline.numbered !== numbered) return out(false, numbered ? "its sections aren't numbered" : "its sections are numbered");
  const wrong = never.filter((w) => [flat(outline.title), ...sections].some((s) => new RegExp(w).test(s)));
  if (wrong.length) return out(false, `has: ${wrong.join(" | ")}`);
  const without = has.filter((w) => !sections.some((s) => new RegExp(w).test(s)));
  if (without.length) return out(false, `no section for: ${without.join(" | ")}`);
  if (atLeast !== undefined && sections.length < atLeast) return out(false, `only ${sections.length} sections`);
  if (atMost !== undefined && sections.length > atMost) return out(false, `${sections.length} sections`);
  if (last !== undefined && !new RegExp(last).test(flat(outline.sections.at(-1)!.name))) return out(false, `ends with ${outline.sections.at(-1)!.name}`);
  const blank = got.missing.map(flat);
  const unsaid = missing.filter((w) => !blank.some((m) => new RegExp(w).test(m)));
  if (unsaid.length) return out(false, `doesn't say it's missing: ${unsaid.join(" | ")}`);
  const given = notMissing.filter((w) => blank.some((m) => new RegExp(w).test(m)));
  if (given.length) return out(false, `says it's missing, and it's given: ${given.join(" | ")}`);
  const before = c.redo?.outline.sections ?? [];
  const places = kept.map((name) => {
    const was = before.find((s) => s.name === name)!;
    return outline.sections.findIndex((s) => s.name === was.name && s.covers === was.covers && s.titled === was.titled);
  });
  const changed = kept.filter((_, i) => places[i]! < 0);
  if (changed.length) return out(false, `changed what it wasn't asked to: ${changed.join(", ")}`);
  if (places.some((at, i) => i > 0 && at < places[i - 1]!)) return out(false, "changed the order it wasn't asked to");
  const unnamed = fromRecords.filter((t) => !got.records.some((r) => r.title === t));
  if (unnamed.length) return out(false, `doesn't say it's from: ${unnamed.join(" | ")}`);
  const used = outline.sections.flatMap((s) => (s.clause ? [s.clause.title] : []));
  const left = uses.filter((t) => !used.includes(t));
  if (left.length) return out(false, `doesn't use the clause: ${left.join(" | ")}`);
  const misused = unused.filter((t) => used.includes(t));
  if (misused.length) return out(false, `uses the wrong clause: ${misused.join(" | ")}`);
  if (template !== undefined && (got.template?.name ?? null) !== template) return out(false, got.template ? `offers the template “${got.template.name}”` : `doesn't offer the template “${template}”`);
  return out(true, "plans what was asked, from what it was given");
}

export async function runDocsDraftCase(c: DocsDraftCase, model: StructuredModel): Promise<FeatureScore> {
  const given = { request: c.request, known: c.known, ...(c.records ? { records: { records: c.records, today: c.today ?? "" } } : {}) };
  if (c.kind === "outline") return scoreOutline(c, await outlineDocument({ ...given, redo: c.redo, library: c.library }, model));
  const got: DocWriting = await writeSection({ ...given, outline: c.outline, at: c.at, passages: passagesOf(c.content) }, model);
  return scoreDocsWriteCase(c, got);
}

export const docsDraft: FeatureEval = {
  name: "docs-draft",
  promptVersion: DOC_DRAFT_PROMPT_VERSION,
  cases: () => loadDocsDraftCases().map((c) => ({ id: c.id, group: c.kind, run: (model) => runDocsDraftCase(c, model) })),
};
