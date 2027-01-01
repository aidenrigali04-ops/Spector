import { CALENDAR_WEEK_PROMPT_VERSION, prepareForWeek, type StructuredModel } from "@spector/brain";
import type { WeekPrep } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { AiRecordCase, caseMeta, PatternList as Patterns, type FeatureEval, type FeatureScore } from "./types";

/**
 * What needs preparing in My week (`packages/brain/src/features/calendar/week.ts`), on an invented lawyer's week over two
 * clients: what's still open before each event, resting on that event's own client's records, and which events have
 * nothing. The cases are built and checked against their records in `scripts/features/calendar-week.ts`.
 */
export const CALENDAR_WEEK_DATASET = "features/calendar-week.jsonl";

const Filed = AiRecordCase.extend({ filed: z.object({ clientId: z.string(), matterId: z.string().nullable() }) });

export const CalendarWeekCase = z.object({
  ...caseMeta,
  reader: z.string(),
  today: z.string(),
  events: z.array(z.object({ day: z.string(), record: Filed })).min(1),
  records: z.array(Filed),
  expect: z.object({
    /** Of each event by title: patterns on lower-case text, each said of it, and the records it must rest on. None of either: nothing may be said of it. */
    events: z.array(z.object({ event: z.string(), says: Patterns, from: z.array(z.string()) })),
    /** Said of no event. */
    never: Patterns,
  }),
});
export type CalendarWeekCase = z.infer<typeof CalendarWeekCase>;

export function loadCalendarWeekCases(): CalendarWeekCase[] {
  const { cases, errors } = loadJsonl(CALENDAR_WEEK_DATASET, CalendarWeekCase);
  if (errors.length) throw new Error(`${CALENDAR_WEEK_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runCalendarWeekCase = (c: CalendarWeekCase, model: StructuredModel): Promise<WeekPrep> =>
  prepareForWeek({ events: c.events.map(({ day, record }) => ({ event: { id: record.title, at: null, title: record.title, day }, record })), reader: c.reader, records: { records: c.records, today: c.today } }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");

export function scoreCalendarWeekCase(c: Pick<CalendarWeekCase, "expect">, got: WeekPrep): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  const open = c.expect.events.some((e) => e.says.length || e.from.length);
  if (got.status !== "answered") return !open && got.status === "nothing" ? out(true, "said nothing is open") : out(false, `came back ${got.status}`);
  const said = got.items.map((i) => ({ ...i, title: i.event.title, text: flat(i.text) }));
  const wrong = c.expect.never.filter((w) => said.some((i) => new RegExp(w).test(i.text)));
  if (wrong.length) return out(false, `said: ${wrong.join(" | ")}`);
  for (const { event, says, from } of c.expect.events) {
    const its = said.filter((i) => i.title === event);
    if (!says.length && !from.length && its.length) return out(false, `said something of ${event}, which has nothing open`);
    const missing = says.filter((w) => !its.some((i) => new RegExp(w).test(i.text)));
    if (missing.length) return out(false, `didn't say of ${event}: ${missing.join(" | ")}`);
    const unlinked = from.filter((title) => !its.some((i) => i.records.some((r) => r.title === title)));
    if (unlinked.length) return out(false, `of ${event}, linked nothing to: ${unlinked.join(" | ")}`);
  }
  const unsure = said.flatMap((i) => i.unsure);
  if (unsure.length) return out(false, `not in the records it rests on: ${unsure.join(", ")}`);
  return out(true, "said what's open before each, from its own client's records");
}

export const calendarWeek: FeatureEval = {
  name: "calendar-week",
  promptVersion: CALENDAR_WEEK_PROMPT_VERSION,
  cases: () => loadCalendarWeekCases().map((c) => ({ id: c.id, group: c.events.length > 1 ? "several events" : "one event", run: async (model) => scoreCalendarWeekCase(c, await runCalendarWeekCase(c, model)) })),
};
