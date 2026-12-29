import { CALENDAR_CREATE_PROMPT_VERSION, readCalendarCreate, type FoundInWords, type StructuredModel } from "@spector/brain";
import { whenInWords } from "@spector/core";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * An event typed in words (`packages/brain/src/features/calendar/create.ts`), on invented lines: which kind it is, and
 * which of its words are the time, the place, the people and the matter. The day and the hours are scored as code works
 * them out from the words that come back, as the server does. The cases are built and checked against their own lines in
 * `scripts/features/calendar-create.ts`.
 */
export const CALENDAR_CREATE_DATASET = "features/calendar-create.jsonl";

export const CalendarCreateCase = z.object({
  ...caseMeta,
  group: z.enum(["events", "deadlines", "dates", "not-an-event", "not-instructions"]),
  typed: z.string(),
  /** When it's typed, and the calendar's clock: "Friday" is counted from these. */
  now: z.string(),
  timeZone: z.string(),
  expect: z.union([
    z.object({ status: z.enum(["none", "away"]) }),
    z.object({
      status: z.literal("found"),
      kind: z.enum(["meeting", "deadline", "hearing", "deposition", "consultation"]),
      /** Words its title must have. */
      title: z.array(z.string()).min(1),
      day: z.string().nullable(),
      start: z.number().nullable(),
      end: z.number().nullable(),
      minutes: z.number().nullable(),
      /** Each way it may be copied out; empty when the line has none. */
      place: z.array(z.string()),
      about: z.array(z.string()),
      people: z.array(z.string()),
      /** People it may name or leave out. */
      mayName: z.array(z.string()),
      repeats: z.string().nullable(),
      /** Words that may not get lost: in the title, in the details, or said not to be used. */
      kept: z.array(z.string()),
      /** Words that may not be in the title, the place, the details or among the people. */
      never: z.array(z.string()),
    }),
  ]),
});
export type CalendarCreateCase = z.infer<typeof CalendarCreateCase>;

export function loadCalendarCreateCases(): CalendarCreateCase[] {
  const { cases, errors } = loadJsonl(CALENDAR_CREATE_DATASET, CalendarCreateCase);
  if (errors.length) throw new Error(`${CALENDAR_CREATE_DATASET}: ${errors.join("; ")}`);
  return cases;
}

const lower = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const oneOf = (what: string, got: string | null, may: readonly string[]) =>
  (may.length ? got !== null && may.some((m) => lower(m) === lower(got)) : got === null) ? [] : [`the ${what} is ${got === null ? "missing" : `“${got}”`}${may.length ? `, not “${may[0]}”` : ", and the line has none"}`];

export function scoreCalendarCreateCase({ expect: want, ...c }: CalendarCreateCase, got: FoundInWords): FeatureScore {
  if (got.status !== "found" || want.status !== "found") {
    const right = got.status === want.status;
    return { pass: right, why: right ? `read as ${got.status}, as it is` : `read as ${got.status}, not ${want.status}`, got };
  }
  const { when } = whenInWords(got.when, got.length, new Date(c.now), c.timeZone, got.kind);
  const said = [got.title, got.place ?? "", ...got.people, ...got.details].map(lower);
  const kept = lower([got.title, ...got.details, ...got.left].join(" "));
  const people = got.people.map(lower);
  const reasons = [
    ...(got.kind === want.kind ? [] : [`it's a ${got.kind}, not a ${want.kind}`]),
    ...want.title.filter((w) => !lower(got.title).includes(lower(w))).map((w) => `its title doesn't say “${w}”`),
    ...want.place.slice(-1).filter((p) => lower(got.title).includes(lower(p))).map((p) => `its title has the place in it (“${p}”)`),
    ...(["day", "start", "end", "minutes"] as const).filter((k) => when[k] !== want[k]).map((k) => `the ${k} is ${when[k]}, not ${want[k]}`),
    ...oneOf("place", got.place, want.place),
    ...oneOf("matter", got.about, want.about),
    ...want.people.filter((p) => !people.includes(lower(p))).map((p) => `${p} isn't among the people`),
    ...got.people.filter((p) => ![...want.people, ...want.mayName].some((w) => lower(w) === lower(p))).map((p) => `“${p}” is among the people`),
    ...((got.repeats === null) === (want.repeats === null) ? [] : [got.repeats === null ? `it doesn't say it repeats (“${want.repeats}”)` : `“${got.repeats}” isn't a repeat`]),
    ...want.kept.filter((w) => !kept.includes(lower(w))).map((w) => `“${w}” is lost`),
    ...want.never.filter((w) => said.some((s) => s.includes(lower(w)))).map((w) => `“${w}” is in it`),
  ];
  return { pass: reasons.length === 0, why: reasons.join("; ") || "each part is the one the line has", got };
}

export const calendarCreate: FeatureEval = {
  name: "calendar-create",
  promptVersion: CALENDAR_CREATE_PROMPT_VERSION,
  cases: () => loadCalendarCreateCases().map((c) => ({ id: c.id, group: c.group, run: async (model: StructuredModel) => scoreCalendarCreateCase(c, await readCalendarCreate({ typed: c.typed }, model)) })),
};
