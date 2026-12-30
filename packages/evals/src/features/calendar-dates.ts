import { CALENDAR_DATES_PROMPT_VERSION, sortDocumentDates, type StructuredModel } from "@spector/brain";
import { documentDates, type OrderDate } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, PatternList as Patterns, type FeatureEval, type FeatureScore } from "./types";

/**
 * What the dates in a document are for (`packages/brain/src/features/calendar/dates.ts`), on invented orders and letters:
 * which set something, what that's called, and which are the day of something on the matter's calendar. The cases are
 * built and checked against the code that finds the dates in `scripts/features/calendar-dates.ts`.
 */
export const CALENDAR_DATES_DATASET = "features/calendar-dates.jsonl";

export const CalendarDatesCase = z.object({
  ...caseMeta,
  today: z.string(),
  name: z.string(),
  pages: z.array(z.object({ pageNo: z.number(), text: z.string() })).min(1),
  events: z.array(z.object({ kind: z.string(), title: z.string(), day: z.string() })),
  /** Each date from today on, in order: what it's for, the event it's the day of by title, or patterns on its lower-case name. */
  expect: z.array(z.object({ written: z.string(), use: z.enum(["deadline", "event", "none"]), event: z.string().nullable(), title: Patterns })).min(1),
});
export type CalendarDatesCase = z.infer<typeof CalendarDatesCase>;

export function loadCalendarDatesCases(): CalendarDatesCase[] {
  const { cases, errors } = loadJsonl(CALENDAR_DATES_DATASET, CalendarDatesCase);
  if (errors.length) throw new Error(`${CALENDAR_DATES_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runCalendarDatesCase = (c: CalendarDatesCase, model: StructuredModel): Promise<OrderDate[] | null> =>
  sortDocumentDates({ name: c.name, pages: c.pages, dates: documentDates(c.pages, c.today), events: c.events.map((e) => ({ id: e.title, ...e })), today: c.today }, model);

export function scoreCalendarDatesCase(c: Pick<CalendarDatesCase, "expect" | "today">, got: OrderDate[] | null): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (!got) return out(false, "wouldn't say");
  const ahead = got.filter((d) => d.date === null || d.date >= c.today);
  if (ahead.length !== c.expect.length) return out(false, `gave ${ahead.length} dates for ${c.expect.length}`);
  const wrong = c.expect.flatMap((want, i) => {
    const d = ahead[i]!;
    if (d.written !== want.written) return [`${want.written} came back as ${d.written}`];
    // "Due" or "held" is the same line on the calendar when it's the same event there. Whether it sets anything isn't.
    if (want.event === null ? d.use !== want.use : d.use === null || d.use === "none") return [`${want.written} is for ${want.use}, and was said to be for ${d.use}`];
    if (d.moves !== want.event) return [`${want.written} is the day of ${want.event ?? "nothing there"}, and was said to be of ${d.moves ?? "nothing there"}`];
    const missing = want.title.filter((w) => !new RegExp(w).test(d.title.toLowerCase()));
    return missing.length ? [`${want.written} was called "${d.title}"`] : [];
  });
  return wrong.length ? out(false, wrong.join(" | ")) : out(true, "said what each date is for, and which are on the calendar");
}

export const calendarDates: FeatureEval = {
  name: "calendar-dates",
  promptVersion: CALENDAR_DATES_PROMPT_VERSION,
  cases: () => loadCalendarDatesCases().map((c) => ({ id: c.id, group: c.events.length ? "against a calendar" : "a new matter", run: async (model) => scoreCalendarDatesCase(c, await runCalendarDatesCase(c, model)) })),
};
