import { describeChanges, DOC_FINDINGS_PROMPT_VERSION, findDates, findTerms, type StructuredModel } from "@spector/brain";
import { changesBetween, FINDING_KINDS, passagesOf, type DocFindings, type DocJSON } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Findings in a document (`packages/brain/src/features/docs/findings.ts`), on invented documents: every term it
 * defines and every word used as if it were defined, no more and no fewer; the dates someone has to act on, each with
 * who must do what; and what changed between two versions, with nothing said that didn't. The cases are built and
 * checked against their own documents in `scripts/features/docs-findings.ts`.
 */
export const DOCS_FINDINGS_DATASET = "features/docs-findings.jsonl";

const isPattern = (v: string) => {
  try {
    return Boolean(new RegExp(v));
  } catch {
    return false;
  }
};
/** A pattern, matched on text without case and with plain dashes, apostrophes and spaces (`flat`). */
const Pattern = z.string().min(1).refine(isPattern, "not a pattern");
const Content = z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc");
export const DocsFindingsCase = z.object({
  ...caseMeta,
  kind: z.enum(FINDING_KINDS),
  title: z.string(),
  content: Content,
  /** The earlier version, for a comparison. */
  before: Content.optional(),
  expect: z.object({
    status: z.enum(["found", "none"]),
    /** Every term the document defines, and what its meaning must say. One more or one fewer fails. */
    terms: z.array(z.object({ term: z.string(), means: Pattern })).default([]),
    /** Every word used as if it were defined, and the term it stands for. One more or one fewer fails. */
    loose: z.array(z.object({ term: z.string(), meant: z.string().nullable() })).default([]),
    /** Dates that must be listed: their words, what happens then, and the day code reads from the words. */
    dates: z.array(z.object({ words: Pattern, what: Pattern, date: z.string().nullable() })).default([]),
    /** Each is said in some point about the changes. */
    says: z.array(Pattern).default([]),
    /** Words of each change some point must be about. */
    from: z.array(z.string()).default([]),
    /** No date's words, and no sentence about the changes, match any of these. */
    never: z.array(Pattern).default([]),
  }),
});
export type DocsFindingsCase = z.infer<typeof DocsFindingsCase>;

export function loadDocsFindingsCases(): DocsFindingsCase[] {
  const { cases, errors } = loadJsonl(DOCS_FINDINGS_DATASET, DocsFindingsCase);
  if (errors.length) throw new Error(`${DOCS_FINDINGS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export function runDocsFindingsCase(c: DocsFindingsCase, model: StructuredModel): Promise<DocFindings> {
  const input = { title: c.title, passages: passagesOf(c.content) };
  if (c.kind === "changes") return describeChanges({ title: c.title, changes: changesBetween(passagesOf(c.before!), input.passages) }, model);
  return c.kind === "terms" ? findTerms(input, model) : findDates(input, model);
}

const flat = (s: string) => s.toLowerCase().replace(/[‐-―]/g, "-").replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const has = (pattern: string, words: string) => new RegExp(pattern).test(flat(words));

export function scoreDocsFindingsCase(c: DocsFindingsCase, got: DocFindings): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const { status, terms, loose, dates, says, from, never } = c.expect;
  if (got.status === "none") return out(status === "none", "found none");
  if (got.status !== c.kind) return out(false, `came back ${got.status}`);
  if (status === "none") return out(false, "found what isn't there");

  if (got.status === "terms") {
    const more = got.terms.filter((t) => !terms.some((e) => e.term === t.term)).map((t) => t.term);
    const fewer = terms.filter((e) => !got.terms.some((t) => t.term === e.term)).map((e) => e.term);
    if (more.length || fewer.length) return out(false, `terms: ${[...more.map((t) => `${t} isn't one`), ...fewer.map((t) => `${t} is missing`)].join(", ")}`);
    const meanings = got.terms.filter((t) => !has(terms.find((e) => e.term === t.term)!.means, t.meaning)).map((t) => `${t.term}: ${t.meaning}`);
    if (meanings.length) return out(false, `not what it means: ${meanings.join(" | ")}`);
    const moreLoose = got.loose.filter((t) => !loose.some((e) => e.term === t.term)).map((t) => t.term);
    const fewerLoose = loose.filter((e) => !got.loose.some((t) => t.term === e.term)).map((e) => e.term);
    if (moreLoose.length || fewerLoose.length)
      return out(false, `used but not defined: ${[...moreLoose.map((t) => `${t} isn't one`), ...fewerLoose.map((t) => `${t} is missing`)].join(", ")}`);
    const stands = got.loose.filter((t) => loose.find((e) => e.term === t.term)!.meant !== t.meant);
    if (stands.length) return out(false, `stands for: ${stands.map((t) => `${t.term}: ${t.meant ?? "nothing"}`).join(", ")}`);
    const unsure = got.terms.flatMap((t) => t.unsure);
    return unsure.length ? out(false, `not in the passages it links to: ${unsure.join(", ")}`) : out(true, "every term, and nothing else");
  }

  if (got.status === "dates") {
    const wrong = got.dates.filter((d) => never.some((w) => has(w, d.words)));
    if (wrong.length) return out(false, `not a date to act on: ${wrong.map((d) => d.words).join(" | ")}`);
    const missing = dates.filter((e) => !got.dates.some((d) => has(e.words, d.words) && has(e.what, d.what) && d.date === e.date));
    if (missing.length) {
      const near = (e: (typeof dates)[number]) => got.dates.find((d) => has(e.words, d.words));
      return out(false, `dates: ${missing.map((e) => (near(e) ? `${near(e)!.words} (${near(e)!.date ?? "no day"}): ${near(e)!.what}` : `no ${e.words}`)).join(" | ")}`);
    }
    const unsure = got.dates.flatMap((d) => d.unsure);
    return unsure.length ? out(false, `not in the passages it links to: ${unsure.join(", ")}`) : out(true, "every date, with what happens then");
  }

  if (got.status !== "changes") return out(false, "came back as something else");
  const points = got.points.map((p) => flat(p.what));
  const wrong = points.flatMap((p) => p.split(/(?<=[.!?;])\s+/)).filter((said) => never.some((w) => new RegExp(w).test(said)));
  if (wrong.length) return out(false, `said: ${wrong.join(" | ")}`);
  const unsure = got.points.flatMap((p) => p.unsure);
  if (unsure.length) return out(false, `not in the changes it links to: ${unsure.join(", ")}`);
  const unsaid = says.filter((w) => !points.some((said) => new RegExp(w).test(said)));
  if (unsaid.length) return out(false, `didn't say: ${unsaid.join(" | ")}`);
  const about = got.points.flatMap((p) => p.changes.map((ch) => flat(`${ch.before ?? ""} ${ch.after ?? ""}`)));
  const untold = from.filter((w) => !about.some((words) => words.includes(flat(w))));
  if (untold.length) return out(false, `no point is about: ${untold.join(" | ")}`);
  return out(true, "said what changed, and only that");
}

export const docsFindings: FeatureEval = {
  name: "docs-findings",
  promptVersion: DOC_FINDINGS_PROMPT_VERSION,
  cases: () => loadDocsFindingsCases().map((c) => ({ id: c.id, group: c.kind, run: async (model) => scoreDocsFindingsCase(c, await runDocsFindingsCase(c, model)) })),
};
