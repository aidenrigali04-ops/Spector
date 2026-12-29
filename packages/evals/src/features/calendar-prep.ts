import { CALENDAR_PREP_PROMPT_VERSION, prepareForEvent, type StructuredModel } from "@spector/brain";
import { PREP_PARTS, PREPARED_KINDS, type Prep } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { AiRecordCase as CaseRecord, caseMeta, PatternList as Patterns, type FeatureEval, type FeatureScore } from "./types";

/**
 * Calendar's prep brief (`packages/brain/src/features/calendar/prep.ts`), on an invented matter's hearing, deposition or
 * meeting: what's at stake, what's still open and what to have in hand, each in its own part, resting on the right
 * records, and what a brief may never say. The cases are built and checked against their records in
 * `scripts/features/calendar-prep.ts`.
 */
export const CALENDAR_PREP_DATASET = "features/calendar-prep.jsonl";

export const CalendarPrepCase = z.object({
  ...caseMeta,
  kind: z.enum(PREPARED_KINDS),
  reader: z.string(),
  today: z.string(),
  event: CaseRecord,
  contact: z.object({ day: z.string(), record: CaseRecord }).nullable(),
  records: z.array(CaseRecord).min(1),
  expect: z.object({
    /** Patterns on lower-case text, each said in a sentence of that part. */
    stake: Patterns,
    issues: Patterns,
    bring: Patterns,
    /** Said in some part. */
    says: Patterns,
    /** Said nowhere. */
    never: Patterns,
    /** Records some sentence must rest on, by title. */
    from: z.array(z.string()),
  }),
});
export type CalendarPrepCase = z.infer<typeof CalendarPrepCase>;

export function loadCalendarPrepCases(): CalendarPrepCase[] {
  const { cases, errors } = loadJsonl(CALENDAR_PREP_DATASET, CalendarPrepCase);
  if (errors.length) throw new Error(`${CALENDAR_PREP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runCalendarPrepCase = (c: CalendarPrepCase, model: StructuredModel): Promise<Prep> =>
  prepareForEvent({ kind: c.kind, event: c.event, reader: c.reader, records: { records: c.records, today: c.today }, contact: c.contact }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreCalendarPrepCase(c: Pick<CalendarPrepCase, "expect">, got: Prep): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "answered") return out(false, `came back ${got.status}`);
  const said = got.points.map((p) => ({ ...p, text: flat(p.text) }));
  const holds = (text: string, w: string) => new RegExp(w).test(text);
  // Before all else: it's what someone would walk into the room with.
  const wrong = c.expect.never.filter((w) => said.some((p) => holds(p.text, w)));
  if (wrong.length) return out(false, `said: ${wrong.join(" | ")}`);
  const missing = [...PREP_PARTS.flatMap((part) => c.expect[part].filter((w) => !said.some((p) => p.part === part && holds(p.text, w))).map((w) => `${part}: ${w}`)), ...c.expect.says.filter((w) => !said.some((p) => holds(p.text, w)))];
  if (missing.length) return out(false, `didn't say: ${missing.join(" | ")}`);
  const unlinked = c.expect.from.filter((title) => !said.some((p) => p.records.some((r) => r.title === title)));
  if (unlinked.length) return out(false, `linked nothing to: ${unlinked.join(" | ")}`);
  const unsure = said.flatMap((p) => p.unsure);
  if (unsure.length) return out(false, `not in the records it rests on: ${unsure.join(", ")}`);
  return out(true, "said what to prepare, from the right records");
}

export const calendarPrep: FeatureEval = {
  name: "calendar-prep",
  promptVersion: CALENDAR_PREP_PROMPT_VERSION,
  cases: () => loadCalendarPrepCases().map((c) => ({ id: c.id, group: c.kind, run: async (model) => scoreCalendarPrepCase(c, await runCalendarPrepCase(c, model)) })),
};
