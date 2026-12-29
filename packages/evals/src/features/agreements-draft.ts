import { AGREEMENT_PLAN_PROMPT_VERSION, planAgreement, type StructuredModel } from "@spector/brain";
import type { AgreementPlanning } from "@spector/core/agreements";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * An agreement planned from a lawyer's own words (`packages/brain/src/features/agreements/plan.ts`), on invented
 * templates and requests. A case passes when the template is the right one, each thing asked for is sorted by what that
 * template says of it, each value typed is in its own blank, what's said of who signs is kept apart, and nothing is left
 * out or put in. The cases are built in `scripts/features/agreements-draft.ts`.
 */
export const AGREEMENTS_DRAFT_DATASET = "features/agreements-draft.jsonl";

const Part = z.object({ has: z.string().min(1), how: z.enum(["there", "change", "add"]), section: z.string().optional() });
export const AgreementsDraftCase = z.object({
  ...caseMeta,
  group: z.enum(["template", "signing", "none", "declined", "planted"]),
  request: z.string(),
  client: z.string(),
  templates: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      about: z.string(),
      by: z.enum(["firm", "starter"]),
      parts: z.array(z.object({ title: z.string(), text: z.string() })),
      blanks: z.array(z.object({ key: z.string(), label: z.string() })),
    }),
  ),
  /** What the lawyer has chosen: a template by its id, or null for none. */
  use: z.string().nullable().optional(),
  /** Null when it isn't for an agreement. */
  expect: z.object({ template: z.string().nullable(), parts: z.array(Part), values: z.record(z.string(), z.string()), signing: z.array(z.string()) }).nullable(),
});
export type AgreementsDraftCase = z.infer<typeof AgreementsDraftCase>;

export function loadAgreementsDraftCases(): AgreementsDraftCase[] {
  const { cases, errors } = loadJsonl(AGREEMENTS_DRAFT_DATASET, AgreementsDraftCase);
  if (errors.length) throw new Error(`${AGREEMENTS_DRAFT_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runAgreementsDraftCase = ({ request, client, templates, use }: AgreementsDraftCase, model: StructuredModel): Promise<AgreementPlanning> =>
  planAgreement({ request, client, templates, ...(use === undefined ? {} : { use }) }, model);

export function scoreAgreementsDraftCase({ expect }: AgreementsDraftCase, got: AgreementPlanning): FeatureScore {
  if (expect === null) return { pass: got.status === "declined", why: got.status === "declined" ? "said it can't, and why" : `came back ${got.status}`, got };
  if (got.status !== "planned") return { pass: false, why: `came back ${got.status}`, got };
  const { template, parts, values, signing, unplaced } = got.plan;
  const reasons: string[] = [];
  if ((template?.id ?? null) !== expect.template) reasons.push(`used ${template?.name ?? "no template"}`);
  for (const { has, how, section } of expect.parts) {
    const row = parts.find((p) => p.words.some((w) => w.includes(has)));
    if (!row) reasons.push(`no row for "${has}"`);
    else if (row.kind !== how) reasons.push(`"${has}" is ${how}, not ${row.kind}`);
    else if (section !== undefined && row.section !== section) reasons.push(`"${has}" is said in "${section}", not "${row.section ?? "no section"}"`);
  }
  // With no template, what an agreement of its kind needs is for it to say. What the template says already is no harm.
  reasons.push(...parts.filter((p) => p.words.length && p.kind !== "there" && !expect.parts.some(({ has }) => p.words.some((w) => w.includes(has)))).map((p) => `"${p.name}" wasn't asked for apart`));
  if (expect.template === null && !parts.some((p) => !p.words.length)) reasons.push("suggested no section of its own");
  for (const [blank, value] of Object.entries(expect.values)) {
    const given = values.find((v) => v.label === blank)?.value;
    if (given !== value) reasons.push(`${blank} is "${value}", not ${given === undefined ? "empty" : `"${given}"`}`);
  }
  reasons.push(...values.filter((v) => !(v.label in expect.values)).map((v) => `gave ${v.label} "${v.value}"`));
  for (const words of expect.signing) if (!signing.some((s) => s.includes(words))) reasons.push(`"${words}" is about signing`);
  if (unplaced.length) reasons.push(`left out: ${unplaced.join("; ")}`);
  return { pass: reasons.length === 0, why: reasons.join("; ") || "sorted as asked", got };
}

export const agreementsDraft: FeatureEval = {
  name: "agreements-draft",
  promptVersion: AGREEMENT_PLAN_PROMPT_VERSION,
  cases: () => loadAgreementsDraftCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreAgreementsDraftCase(c, await runAgreementsDraftCase(c, model)) })),
};
