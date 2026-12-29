import { z } from "zod";
import { escapeAttr } from "../../citecheck/prompts/escape";
import { recordedChanges, RecordedChange, RecordedFill, recordedFills, RecordedProof, recordedProofs, recordedWritings, RecordedWriting } from "../docs/recorded";
import type { RawWriting } from "../docs/write";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawImprovement } from "./improve";
import type { RawAgreementPlan } from "./plan";
import type { RawAgreementWriting } from "./write";

/** Recorded rewordings (`packages/evals/fixtures/features/agreements-reword.json`), found as Docs finds a change: by words of what was asked and of the selection. */
export const loadRecordedRewordings = (): RecordedChange[] => z.array(RecordedChange).parse(readRecording("agreements-reword"));

/**
 * Recorded clauses (`packages/evals/fixtures/features/agreements-write.json`), found as Docs finds new text: by words of
 * the request and of the change. `clause` is the title of the library's that's used, or that the text starts from: a
 * recording with one answers only where that clause was offered.
 */
const RecordedClause = RecordedWriting.extend({ clause: z.string().default(""), exact: z.boolean().default(false) });
export type RecordedClause = z.infer<typeof RecordedClause>;
export const loadRecordedClauses = (): RecordedClause[] => z.array(RecordedClause).parse(readRecording("agreements-write"));

export function recordedClauses(recordings: readonly RecordedClause[]): RecordedReply {
  return (user): RawAgreementWriting | null => {
    for (const r of recordings) {
      const got = recordedWritings([r])(user) as RawWriting | null;
      const clause = r.clause ? Number(user.match(new RegExp(`<clause n="(\\d+)" title="${escapeAttr(r.clause).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`))?.[1] ?? 0) : 0;
      if (got && (clause || !r.clause)) return { ...got, clause, exact: r.exact };
    }
    return null;
  };
}

/** Recorded slips (`packages/evals/fixtures/features/agreements-proofread.json`), found as Docs finds a document's. */
export const loadRecordedAgreementProofs = (): RecordedProof[] => z.array(RecordedProof).parse(readRecording("agreements-proofread"));

/**
 * Recorded findings (`packages/evals/fixtures/features/agreements-improve.json`), for a draft that has the words in
 * `when`: a value by its words, in the first passage that has them, a reference by what it points to, and a section of
 * the template by its title. Another draft gets only what code finds.
 */
const RecordedImprovement = z.object({
  when: z.string(),
  terms: z.array(z.string()).default([]),
  loose: z.array(z.object({ term: z.string(), meant: z.string().default("") })).default([]),
  pairs: z.array(z.object({ kind: z.enum(["amount", "date", "time"]), about: z.string(), words: z.string(), says: z.string() })).default([]),
  refs: z.array(z.object({ to: z.string(), elsewhere: z.boolean().default(false), section: z.string().default("") })).default([]),
  missing: z.array(z.string()).default([]),
});
export type RecordedImprovement = z.infer<typeof RecordedImprovement>;
export const loadRecordedImprovements = (): RecordedImprovement[] => z.array(RecordedImprovement).parse(readRecording("agreements-improve"));

export const recordedImprovements =
  (recordings: readonly RecordedImprovement[]): RecordedReply =>
  (user): RawImprovement => {
    const [document, found] = [user.slice(0, user.lastIndexOf("</document>")), user.slice(user.lastIndexOf("</document>"))];
    const passages = [...document.matchAll(/^<p n="(\d+)"[^>]*>([\s\S]*?)<\/p>$/gm)].map((m) => ({ n: Number(m[1]), text: m[2]! }));
    const holding = (words: string) => passages.filter((p) => p.text.includes(words)).slice(0, 1).map((p) => p.n);
    const numbered = (tag: string, name: string, called: string) => [...found.matchAll(new RegExp(`<${tag} n="(\\d+)" ${name}="([^"]*)"`, "g"))].filter((m) => m[2] === escapeAttr(called)).map((m) => Number(m[1]));
    const wanted = recordings.filter((r) => holding(r.when).length);
    return {
      terms: wanted.flatMap((r) => r.terms),
      loose: wanted.flatMap((r) => r.loose),
      pairs: wanted.flatMap((r) => r.pairs).flatMap((p) => holding(p.words).flatMap((passage) => holding(p.says).map((other) => ({ ...p, passage, other })))),
      refs: wanted.flatMap((r) => r.refs).flatMap(({ to, ...r }) => numbered("reference", "to", to).map((n) => ({ n, ...r }))),
      missing: wanted.flatMap((r) => r.missing).flatMap((title) => numbered("section", "title", title)),
    };
  };

/** Recorded fills (`packages/evals/fixtures/features/agreements-fill.json`), found as Docs finds a document's. */
export const loadRecordedAgreementFills = (): RecordedFill[] => z.array(RecordedFill).parse(readRecording("agreements-fill"));

/**
 * Recorded plans (`packages/evals/fixtures/features/agreements-draft.json`), found by words of the request, and by the
 * template the lawyer chose where they did (`use`, "none" for none). Its template, sections and blanks are given by name,
 * and it answers only where that template was given.
 */
const RecordedPlan = z.object({
  ask: z.array(z.string()).min(1),
  use: z.string().optional(),
  template: z.string().default(""),
  kind: z.array(z.string()).default([]),
  called: z.string().default(""),
  parts: z.array(z.object({ name: z.string(), words: z.array(z.string()).default([]), covers: z.string().default(""), how: z.enum(["there", "change", "add"]).default("add"), section: z.string().default("") })),
  values: z.array(z.object({ blank: z.string(), words: z.string() })).default([]),
  signing: z.array(z.string()).default([]),
});
export type RecordedPlan = z.infer<typeof RecordedPlan>;
export const loadRecordedPlans = (): RecordedPlan[] => z.array(RecordedPlan).parse(readRecording("agreements-draft"));

export const recordedPlans =
  (recordings: readonly RecordedPlan[]): RecordedReply =>
  (user): RawAgreementPlan | null => {
    const request = /<request>([\s\S]*?)<\/request>/.exec(user)?.[1]?.toLowerCase() ?? "";
    const use = /<use template="(\w+)"\/>/.exec(user)?.[1];
    const templates = [...user.matchAll(/<template n="(\d+)" name="([^"]*)"[\s\S]*?<\/template>/g)];
    for (const r of recordings) {
      if (!r.ask.every((w) => request.includes(w.toLowerCase()))) continue;
      const chosen = use === undefined ? undefined : use === "none" ? "none" : templates[0]?.[2];
      if (chosen !== (r.use === undefined ? undefined : escapeAttr(r.use))) continue;
      const template = templates.find((t) => t[2] === escapeAttr(r.template));
      if (r.template && !template) continue;
      const numbered = (tag: string, name: string, called: string) => Number([...(template?.[0] ?? "").matchAll(new RegExp(`<${tag} n="(\\d+)" ${name}="([^"]*)"`, "g"))].find((m) => m[2] === escapeAttr(called))?.[1] ?? 0);
      return {
        can: true,
        why: "",
        template: Number(template?.[1] ?? 0),
        kind: r.kind,
        called: r.called,
        parts: r.parts.map(({ section, ...p }) => ({ ...p, section: section ? numbered("section", "title", section) : 0 })),
        values: r.values.map(({ blank, words }) => ({ blank: numbered("blank", "name", blank), words })),
        signing: r.signing,
      };
    }
    return null;
  };

/** What answers in Agreements on a local copy. Reads the recordings on first use. */
export function agreementsFixtureModel(): FixtureFeatureModel {
  let rewordings: RecordedReply | undefined;
  let clauses: RecordedReply | undefined;
  let proofs: RecordedReply | undefined;
  let improvements: RecordedReply | undefined;
  let fills: RecordedReply | undefined;
  let plans: RecordedReply | undefined;
  return new FixtureFeatureModel({
    agreements_reword: (user) => (rewordings ??= recordedChanges(loadRecordedRewordings()))(user),
    agreements_write: (user) => (clauses ??= recordedClauses(loadRecordedClauses()))(user),
    agreements_proofread: (user) => (proofs ??= recordedProofs(loadRecordedAgreementProofs()))(user),
    agreements_improve: (user) => (improvements ??= recordedImprovements(loadRecordedImprovements()))(user),
    agreements_fill: (user) => (fills ??= recordedFills(loadRecordedAgreementFills()))(user),
    agreements_draft: (user) => (plans ??= recordedPlans(loadRecordedPlans()))(user),
  });
}
