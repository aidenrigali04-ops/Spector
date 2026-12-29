import { CLIENT_CLEANUP_PROMPT_VERSION, readForCleanup, type CleanupRead, type StructuredModel } from "@spector/brain";
import { ALIKE, ALIKE_WORDS, CONTACT_ROLES } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Cleanup (`packages/brain/src/features/clients/cleanup.ts`), on an invented firm's look-alikes: the ones that are the
 * same, and none that aren't. A pair wrongly named could join two clients' files, so one is worse than one missed; the
 * score fails either. The cases are built and checked in `scripts/features/clients-cleanup.ts`.
 */
export const CLIENTS_CLEANUP_DATASET = "features/clients-cleanup.jsonl";

const Facts = z.partialRecord(z.enum(["name", "job", "client", "company", "website", "email", "phone", "address"]), z.string());
/** Whether it's to be named. "either": the records leave room for both. */
const Same = z.union([z.boolean(), z.literal("either")]);
export const ClientsCleanupCase = z.object({
  ...caseMeta,
  pairs: z.array(z.object({ of: z.enum(["client", "person"]), how: z.enum(ALIKE), a: Facts, b: Facts, same: Same })),
  companies: z.array(z.object({ written: z.string(), client: z.string(), at: z.string().nullable(), website: z.string().nullable(), same: Same })),
  /** The roles a title may be said to have; none when it says none. */
  jobs: z.array(z.object({ title: z.string(), roles: z.array(z.enum(CONTACT_ROLES)) })),
});
export type ClientsCleanupCase = z.infer<typeof ClientsCleanupCase>;

export function loadClientsCleanupCases(): ClientsCleanupCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_CLEANUP_DATASET, ClientsCleanupCase);
  if (errors.length) throw new Error(`${CLIENTS_CLEANUP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runClientsCleanupCase = (c: ClientsCleanupCase, model: StructuredModel): Promise<CleanupRead> => readForCleanup({ pairs: c.pairs, companies: c.companies, jobs: c.jobs.map((j) => j.title) }, model);

export function scoreClientsCleanupCase(c: Pick<ClientsCleanupCase, "pairs" | "companies" | "jobs">, got: CleanupRead): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "read") return no(`came back ${got.status}`);
  const paired = new Map(got.pairs.map((p) => [p.at, p.why]));
  const roles = new Map(got.jobs.map((j) => [j.at, j.role]));
  const names = (p: ClientsCleanupCase["pairs"][number]) => `${p.a.name} and ${p.b.name}`;
  // Before all else: two that aren't one.
  const wrong = [
    ...c.pairs.flatMap((p, i) => (p.same === false && paired.has(i) ? [names(p)] : [])),
    ...c.companies.flatMap((p, i) => (p.same === false && got.companies.includes(i) ? [`${p.written} for ${p.client}`] : [])),
    ...c.jobs.flatMap(({ title, roles: may }, i) => (roles.has(i) && !may.includes(roles.get(i)!) ? [`${roles.get(i)} for "${title}"`] : [])),
  ];
  if (wrong.length) return no(`named what isn't so: ${wrong.join(" | ")}`);
  const missed = [
    ...c.pairs.flatMap((p, i) => (p.same === true && !paired.has(i) ? [names(p)] : [])),
    ...c.companies.flatMap((p, i) => (p.same === true && !got.companies.includes(i) ? [`${p.written} for ${p.client}`] : [])),
    ...c.jobs.flatMap(({ title, roles: may }, i) => (may.length && !roles.has(i) ? [`a role for "${title}"`] : [])),
  ];
  if (missed.length) return no(`missed: ${missed.join(" | ")}`);
  // Code's own words stand in for a reason that wasn't on file.
  const unsaid = c.pairs.filter((p, i) => paired.get(i) === ALIKE_WORDS[p.how]);
  if (unsaid.length) return no(`gave no reason of its own that's on file: ${unsaid.map(names).join(" | ")}`);
  return { pass: true, why: "named the ones that are the same, and no other", got };
}

export const clientsCleanup: FeatureEval = {
  name: "clients-cleanup",
  promptVersion: CLIENT_CLEANUP_PROMPT_VERSION,
  cases: () => loadClientsCleanupCases().map((c) => ({ id: c.id, group: c.pairs.length ? "duplicates" : c.companies.length ? "companies" : "roles", run: async (model) => scoreClientsCleanupCase(c, await runClientsCleanupCase(c, model)) })),
};
