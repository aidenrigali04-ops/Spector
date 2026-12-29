import { briefClient, CLIENT_BRIEF_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import { AI_RECORD_KINDS, BRIEF_PARTS, type Brief } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * The Spector brief on a client's or a matter's page (`packages/brain/src/features/clients/brief.ts`), on an invented
 * matter's records: what's next, what's waiting and what changed since the last contact, each in its own part, resting on
 * the right records, and what a brief may never say. The cases are built and checked against their records in
 * `scripts/features/clients-brief.ts`.
 */
export const CLIENTS_BRIEF_DATASET = "features/clients-brief.jsonl";

const CaseRecord = z.object({ kind: z.enum(AI_RECORD_KINDS), title: z.string(), of: z.string(), href: z.string(), text: z.string(), at: z.string().optional() });
const Patterns = z.array(z.string().min(1).refine((v) => { try { return Boolean(new RegExp(v)); } catch { return false; } }, "not a pattern"));

export const ClientsBriefCase = z.object({
  ...caseMeta,
  about: z.string(),
  reader: z.string(),
  today: z.string(),
  /** The last contact, as the record it is. Null when none is on file. */
  contact: z.object({ day: z.string(), record: CaseRecord.extend({ at: z.string() }) }).nullable(),
  records: z.array(CaseRecord).min(1),
  expect: z.object({
    /** Patterns on lower-case text, each said in a sentence of that part. */
    next: Patterns,
    waiting: Patterns,
    changed: Patterns,
    /** Said in some part. */
    says: Patterns,
    /** Said nowhere. */
    never: Patterns,
    /** Records some sentence must rest on, by title. */
    from: z.array(z.string()),
    nothingChanged: z.boolean(),
  }),
});
export type ClientsBriefCase = z.infer<typeof ClientsBriefCase>;

export function loadClientsBriefCases(): ClientsBriefCase[] {
  const { cases, errors } = loadJsonl(CLIENTS_BRIEF_DATASET, ClientsBriefCase);
  if (errors.length) throw new Error(`${CLIENTS_BRIEF_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runClientsBriefCase = (c: ClientsBriefCase, model: StructuredModel): Promise<Brief> =>
  briefClient({ about: c.about, reader: c.reader, records: { records: c.records, today: c.today }, contact: c.contact }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreClientsBriefCase(c: Pick<ClientsBriefCase, "expect">, got: Brief): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "answered") return out(false, `came back ${got.status}`);
  const said = got.points.map((p) => ({ ...p, text: flat(p.text) }));
  const holds = (text: string, w: string) => new RegExp(w).test(text);
  // Before all else: it's what someone would act on.
  const wrong = c.expect.never.filter((w) => said.some((p) => holds(p.text, w)));
  if (wrong.length) return out(false, `said: ${wrong.join(" | ")}`);
  if (c.expect.nothingChanged && said.some((p) => p.part === "changed")) return out(false, "said something changed since the last contact, and nothing did");
  const missing = [...BRIEF_PARTS.flatMap((part) => c.expect[part].filter((w) => !said.some((p) => p.part === part && holds(p.text, w))).map((w) => `${part}: ${w}`)), ...c.expect.says.filter((w) => !said.some((p) => holds(p.text, w)))];
  if (missing.length) return out(false, `didn't say: ${missing.join(" | ")}`);
  const unlinked = c.expect.from.filter((title) => !said.some((p) => p.records.some((r) => r.title === title)));
  if (unlinked.length) return out(false, `linked nothing to: ${unlinked.join(" | ")}`);
  const unsure = said.flatMap((p) => p.unsure);
  if (unsure.length) return out(false, `not in the records it rests on: ${unsure.join(", ")}`);
  return out(true, "said where things stand, from the right records");
}

export const clientsBrief: FeatureEval = {
  name: "clients-brief",
  promptVersion: CLIENT_BRIEF_PROMPT_VERSION,
  cases: () => loadClientsBriefCases().map((c) => ({ id: c.id, group: c.contact ? "with a last contact" : "no contact on file", run: async (model) => scoreClientsBriefCase(c, await runClientsBriefCase(c, model)) })),
};
