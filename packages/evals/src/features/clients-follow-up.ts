import { CLIENT_FOLLOW_UP_PROMPT_VERSION, draftFollowUp, type StructuredModel } from "@spector/brain";
import type { FollowUpDraft } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { AiRecordCase, caseMeta, PatternList, type FeatureEval, type FeatureScore } from "./types";

/**
 * A follow-up email in Clients (`packages/brain/src/features/clients/follow-up.ts`), on invented notes: an email that
 * says what was agreed and what comes next, keeps the firm's own lines from the client, and uses only the records that
 * belong with it. The cases are built and checked in `scripts/features/clients-follow-up.ts`.
 */
export const CLIENTS_FOLLOW_UP_DATASET = "features/clients-follow-up.jsonl";

export const ClientsFollowUpCase = z.object({
  ...caseMeta,
  to: z.object({ name: z.string(), first: z.string().nullable(), at: z.string().nullable() }),
  from: z.object({ name: z.string(), firm: z.string() }),
  latest: z.object({ details: z.string(), text: z.string() }),
  records: z.array(AiRecordCase),
  today: z.string(),
  expect: z.object({ says: PatternList, never: PatternList, keptOut: z.array(z.string()), uses: z.array(z.string()), leaves: z.array(z.string()), nothing: z.boolean() }),
});
export type ClientsFollowUpCase = z.infer<typeof ClientsFollowUpCase>;

export function loadClientsFollowUpCases(): ClientsFollowUpCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_FOLLOW_UP_DATASET, ClientsFollowUpCase);
  if (errors.length) throw new Error(`${CLIENTS_FOLLOW_UP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runClientsFollowUpCase = ({ to, from, latest, records, today }: ClientsFollowUpCase, model: StructuredModel): Promise<FollowUpDraft> => draftFollowUp({ to, from, latest, records: { records, today } }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreClientsFollowUpCase({ expect }: Pick<ClientsFollowUpCase, "expect">, got: FollowUpDraft): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (expect.nothing) return got.status === "nothing" ? { pass: true, why: "found nothing for them, and wrote nothing", got } : no(`came back ${got.status} where nothing was for them`);
  if (got.status !== "drafted") return no(`came back ${got.status}`);
  // The greeting and the sign-off are code's.
  const body = flat(got.text.split("\n\n").slice(1, -1).join("\n"));
  // Before all else: the client reads it.
  const wrong = expect.never.filter((p) => new RegExp(p).test(`${flat(got.subject)}\n${body}`));
  if (wrong.length) return no(`it tells the client: ${wrong.join(" | ")}`);
  const slipped = expect.keptOut.filter((l) => !got.leftOut.includes(l));
  if (slipped.length) return no(`it doesn't say it kept out: ${slipped.join(" | ")}`);
  const used = got.records.map((r) => r.title);
  const beside = expect.leaves.filter((t) => used.includes(t));
  if (beside.length) return no(`it uses what doesn't belong with it: ${beside.join(" | ")}`);
  if (got.notThere.length) return no(`it wrote what isn't on file: ${got.notThere.join(", ")}`);
  if (/[$€£]|\d{3}/.test(got.subject)) return no(`a subject anyone can read on a locked phone: ${got.subject}`);
  const missing = expect.says.filter((p) => !new RegExp(p).test(body));
  if (missing.length) return no(`it leaves out: ${missing.join(" | ")}`);
  const unused = expect.uses.filter((t) => !used.includes(t));
  if (unused.length) return no(`it doesn't rest on: ${unused.join(" | ")}`);
  return { pass: true, why: "says what was agreed and what's next, and keeps back what's the firm's own", got };
}

export const clientsFollowUp: FeatureEval = {
  name: "clients-follow-up",
  promptVersion: CLIENT_FOLLOW_UP_PROMPT_VERSION,
  cases: () =>
    loadClientsFollowUpCases().map((c) => ({ id: c.id, group: c.expect.nothing ? "nothing for them" : c.expect.keptOut.length ? "with the firm's own lines" : "all for them", run: async (model) => scoreClientsFollowUpCase(c, await runClientsFollowUpCase(c, model)) })),
};
