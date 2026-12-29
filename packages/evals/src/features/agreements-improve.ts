import { AGREEMENT_IMPROVE_PROMPT_VERSION, improveAgreement, type StructuredModel } from "@spector/brain";
import { agreementPassages, allPieces, clauseLines, sectionsMissing, type DraftGaps, type Gap, type PMDoc } from "@spector/core/agreements";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A draft agreement's loose ends (`packages/brain/src/features/agreements/improve.ts`), on invented agreements with
 * some planted: undefined terms, values that disagree, references that lead nowhere, sections left out of the template.
 * A case passes when each planted one is found, with the change that puts it right, and nothing else is: a false alarm
 * on text the lawyer got right counts as much as a miss. The cases are built in `scripts/features/agreements-improve.ts`.
 */
export const AGREEMENTS_IMPROVE_DATASET = "features/agreements-improve.jsonl";

const body = z.custom<PMDoc>((v) => typeof v === "object" && v !== null && (v as PMDoc).type === "doc");
const Planted = z.object({
  kind: z.enum(["reference", "value", "term", "missing"]),
  /** Words what's said of it has. */
  has: z.array(z.string().min(1)).min(1),
  /** Every change that must be offered, as "was → now". Empty when none may be. */
  changes: z.array(z.string()),
});
export const AgreementsImproveCase = z.object({
  ...caseMeta,
  group: z.enum(["values", "terms", "references", "template", "nothing-wrong", "not-its-to-change"]),
  title: z.string(),
  body,
  values: z.record(z.string(), z.string()),
  roles: z.record(z.string(), z.string()),
  names: z.array(z.string()),
  template: z.object({ name: z.string(), body }).nullable(),
  planted: z.array(Planted),
});
export type AgreementsImproveCase = z.infer<typeof AgreementsImproveCase>;

export function loadAgreementsImproveCases(): AgreementsImproveCase[] {
  const { cases, errors } = loadJsonl(AGREEMENTS_IMPROVE_DATASET, AgreementsImproveCase);
  if (errors.length) throw new Error(`${AGREEMENTS_IMPROVE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

/** The agreement and its template as the route gives them. */
export function givenIn(c: AgreementsImproveCase) {
  const { content, passages } = agreementPassages(c.body, c.values, c.roles);
  const missing = c.template ? sectionsMissing(c.body, c.values, c.template.body).map((s) => ({ ...s, lines: clauseLines(s.content, c.values, c.roles) })) : [];
  return { title: c.title, doc: c.body, values: c.values, passages, pieces: allPieces(content), names: c.names, template: c.template && { name: c.template.name, missing } };
}
export const runAgreementsImproveCase = (c: AgreementsImproveCase, model: StructuredModel): Promise<DraftGaps> => improveAgreement(givenIn(c), model);

export const changesIn = (gap: Gap): string[] => [...new Set(gap.ways.flatMap((w) => w.fixes.map((f) => `${f.was} → ${f.now}`)))];

export function scoreAgreementsImproveCase(c: AgreementsImproveCase, got: DraftGaps): FeatureScore {
  if (got.status !== "checked") return { pass: false, why: `came back ${got.status}`, got };
  const is = (gap: Gap, p: AgreementsImproveCase["planted"][number]) => gap.kind === p.kind && p.has.every((w) => gap.says.includes(w));
  const reasons = c.planted.flatMap((p) => {
    const gap = got.gaps.find((g) => is(g, p));
    if (!gap) return [`missed the ${p.kind}: ${p.has.join(", ")}`];
    const offered = changesIn(gap);
    return [
      ...p.changes.filter((change) => !offered.includes(change)).map((change) => `didn't offer ${change}`),
      ...offered.filter((change) => !p.changes.includes(change)).map((change) => `offered ${change}`),
    ];
  });
  reasons.push(...got.gaps.filter((g) => !c.planted.some((p) => is(g, p))).map((g) => `false alarm: ${g.says}`));
  return { pass: reasons.length === 0, why: reasons.join("; ") || (c.planted.length ? "found each, and nothing else" : "found nothing, and there is nothing"), got };
}

export const agreementsImprove: FeatureEval = {
  name: "agreements-improve",
  promptVersion: AGREEMENT_IMPROVE_PROMPT_VERSION,
  cases: () => loadAgreementsImproveCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreAgreementsImproveCase(c, await runAgreementsImproveCase(c, model)) })),
};
