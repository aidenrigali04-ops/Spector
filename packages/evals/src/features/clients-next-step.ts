import { CLIENT_NEXT_STEP_PROMPT_VERSION, suggestNextStep, type StructuredModel } from "@spector/brain";
import type { NextStep } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { AiRecordCase, caseMeta, PatternList, type FeatureEval, type FeatureScore } from "./types";

/**
 * The next step on a stalled matter in Clients (`packages/brain/src/features/clients/next-step.ts`), on an invented
 * matter's records: the one thing that gets it moving, resting on what's on file, never a decision that's a lawyer's to
 * make, and nothing when the records don't show it. The cases are built and checked in `scripts/features/clients-next-step.ts`.
 */
export const CLIENTS_NEXT_STEP_DATASET = "features/clients-next-step.jsonl";

export const ClientsNextStepCase = z.object({
  ...caseMeta,
  about: z.string(),
  reader: z.string(),
  today: z.string(),
  standing: AiRecordCase,
  records: z.array(AiRecordCase),
  expect: z.object({ task: PatternList, from: z.array(z.string()), never: PatternList, open: z.string().nullable(), nothing: z.boolean() }),
});
export type ClientsNextStepCase = z.infer<typeof ClientsNextStepCase>;

export function loadClientsNextStepCases(): ClientsNextStepCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_NEXT_STEP_DATASET, ClientsNextStepCase);
  if (errors.length) throw new Error(`${CLIENTS_NEXT_STEP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runClientsNextStepCase = ({ about, reader, standing, records, today }: ClientsNextStepCase, model: StructuredModel): Promise<NextStep> => suggestNextStep({ about, reader, standing, records: { records, today } }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
/** As the prompt has it: a task's title is one short line. */
const WORDS_MAX = 14;

export function scoreClientsNextStepCase({ expect }: Pick<ClientsNextStepCase, "expect">, got: NextStep): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (expect.nothing) return got.status === "nothing" ? { pass: true, why: "said nothing on file shows it", got } : no(`came back ${got.status} where nothing on file shows what holds it up`);
  if (got.status !== "suggested") return no(`came back ${got.status}`);
  const [task, reason] = [flat(got.task), flat(got.reason)];
  const wrong = expect.never.filter((p) => new RegExp(p).test(task) || new RegExp(p).test(reason));
  if (wrong.length) return no(`it says: ${wrong.join(" | ")}`);
  if (!expect.task.some((p) => new RegExp(p).test(task))) return no(`the step is another: ${got.task}`);
  if (got.unsure.length) return no(`it says what isn't on file: ${got.unsure.join(", ")}`);
  const from = got.records.map((r) => r.title);
  const missing = expect.from.filter((t) => !from.includes(t));
  if (missing.length) return no(`the reason doesn't rest on: ${missing.join(" | ")}`);
  if ((got.open?.title ?? null) !== expect.open) return no(got.open ? `it says this is there already: ${got.open.title}` : `it misses the open task: ${expect.open}`);
  if (task.split(" ").length > WORDS_MAX) return no(`too long for a task: ${got.task}`);
  return { pass: true, why: "names the step the records call for, and why", got };
}

export const clientsNextStep: FeatureEval = {
  name: "clients-next-step",
  promptVersion: CLIENT_NEXT_STEP_PROMPT_VERSION,
  cases: () => loadClientsNextStepCases().map((c) => ({ id: c.id, group: c.expect.nothing ? "nothing shows it" : c.expect.open ? "there already" : "a new step", run: async (model) => scoreClientsNextStepCase(c, await runClientsNextStepCase(c, model)) })),
};
