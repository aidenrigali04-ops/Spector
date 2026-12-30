import { PREP_PARTS } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import { RawCalendarCreate } from "./create";
import type { RawCalendarDates } from "./dates";
import type { RawCalendarPrep } from "./prep";
import type { RawCalendarWeek } from "./week";

/** Calendar's recordings (`packages/evals/fixtures/features/calendar-*.json`). A line is found by its own words. */
const RecordedCreate = z.object({ typed: z.string(), parts: RawCalendarCreate });
export type RecordedCreate = z.infer<typeof RecordedCreate>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");

export function recordedCreates(recordings: readonly RecordedCreate[]): RecordedReply {
  return (user) => {
    const typed = plain((user.match(/^<typed>([\s\S]*)<\/typed>$/m)?.[1] ?? "").replace(/&lt;/g, "<").replace(/&amp;/g, "&"));
    return recordings.find((r) => plain(r.typed) === typed)?.parts ?? null;
  };
}

export const loadRecordedCreates = (): RecordedCreate[] => z.array(RecordedCreate).parse(readRecording("calendar-create"));

/**
 * A prep brief is found by its event's title, and names records by words they hold: a point whose records aren't all in
 * what was given is left out of the reply, so a record the person couldn't read can't come back from here.
 */
const RecordedPrep = z.object({ event: z.string(), points: z.array(z.object({ part: z.enum(PREP_PARTS), text: z.string(), from: z.array(z.string()) })) });
export type RecordedPrep = z.infer<typeof RecordedPrep>;

const recordsIn = (user: string) =>
  [...user.matchAll(/^<record n="(\d+)" kind="(\w+)" title="([^"]*)" of="([^"]*)">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), kind: m[2]!, title: unescaped(m[3]!), of: unescaped(m[4]!), text: unescaped(`${m[3]} ${m[5]}`) }));

const STAND_IN: Partial<Record<string, (typeof PREP_PARTS)[number]>> = { task: "issues", waiting: "issues", document: "bring", agreement: "bring" };

export function recordedPreps(recordings: readonly RecordedPrep[]): RecordedReply {
  return (user): RawCalendarPrep => {
    const [event, ...given] = recordsIn(user);
    const recorded = recordings.find((r) => event && plain(event.title) === plain(r.event));
    // An event nobody recorded a brief of: what's on file by name, a shape to look at and not a brief.
    const points = recorded
      ? recorded.points.flatMap((p) => {
          const passages = p.from.map((words) => [event!, ...given].find((r) => plain(r.text).includes(plain(words)))?.n);
          return passages.every((n) => n !== undefined) ? [{ part: p.part, text: p.text, passages: passages as number[] }] : [];
        })
      : given.flatMap((r) => (STAND_IN[r.kind] ? [{ part: STAND_IN[r.kind]!, text: `${r.title}.`, passages: [r.n] }] : [])).slice(0, 3);
    const part = (name: (typeof PREP_PARTS)[number]) => points.filter((p) => p.part === name).map(({ text, passages }) => ({ text, passages }));
    return { stake: part("stake"), issues: part("issues"), bring: part("bring") };
  };
}

export const loadRecordedPreps = (): RecordedPrep[] => z.array(RecordedPrep).parse(readRecording("calendar-prep"));

/** What a week needs prepared is found by each event's title, and names records the same way. */
const RecordedWeek = z.object({ event: z.string(), text: z.string(), from: z.array(z.string()) });
export type RecordedWeek = z.infer<typeof RecordedWeek>;

const STILL_OPEN: ReadonlySet<string> = new Set(["task", "waiting", "promise"]);

export function recordedWeeks(recordings: readonly RecordedWeek[]): RecordedReply {
  return (user): RawCalendarWeek => {
    const given = recordsIn(user);
    const ahead = [...user.matchAll(/^<ahead n="(\d+)"\/>$/gm)].flatMap((m) => given.find((r) => r.n === Number(m[1])) ?? []);
    return {
      items: ahead.flatMap((event) => {
        const own = given.filter((r) => r === event || r.of === event.of);
        const recorded = recordings.filter((r) => plain(r.event) === plain(event.title));
        // An event nobody recorded anything for: what's open on file by name, a shape to look at.
        if (!recorded.length) return own.filter((r) => STILL_OPEN.has(r.kind)).slice(0, 1).map((r) => ({ event: event.n, text: `${r.title}.`, passages: [r.n] }));
        return recorded.flatMap(({ text, from }) => {
          const passages = from.map((words) => own.find((r) => plain(r.text).includes(plain(words)))?.n);
          return passages.every((n) => n !== undefined) ? [{ event: event.n, text, passages: passages as number[] }] : [];
        });
      }),
    };
  };
}

export const loadRecordedWeeks = (): RecordedWeek[] => z.array(RecordedWeek).parse(readRecording("calendar-week"));

/** What a document's dates are for is found by the words beside each, and what's on the calendar by its title. */
const RecordedDate = z.object({ near: z.string(), written: z.string(), use: z.enum(["deadline", "event", "none"]), title: z.string(), event: z.string().nullable() });
export type RecordedDate = z.infer<typeof RecordedDate>;

export function recordedDates(recordings: readonly RecordedDate[]): RecordedReply {
  return (user): RawCalendarDates => {
    const events = [...user.matchAll(/^<event n="(\d+)" kind="\w+" day="[^"]*">(.*)<\/event>$/gm)].map((m) => ({ n: Number(m[1]), title: plain(unescaped(m[2]!)) }));
    return {
      dates: [...user.matchAll(/<date n="(\d+)">([^<]*)<\/date>/g)].map((m) => {
        const beside = plain(unescaped(user.slice(Math.max(0, m.index - 300), m.index + 200).replace(/<[^>]*>/g, "")));
        const recorded = recordings.find((r) => plain(r.written) === plain(unescaped(m[2]!)) && beside.includes(plain(r.near)));
        // One nobody recorded: a day to put on the calendar, for the person to name.
        return { date: Number(m[1]), use: recorded?.use ?? "deadline", title: recorded?.title ?? "", event: events.find((e) => e.title === plain(recorded?.event ?? ""))?.n ?? 0 };
      }),
    };
  };
}

export const loadRecordedDates = (): RecordedDate[] => z.array(RecordedDate).parse(readRecording("calendar-dates"));

/** What answers in Calendar on a local copy. Reads the recordings on first use. */
export function calendarFixtureModel(): FixtureFeatureModel {
  let create: RecordedReply | undefined;
  let prep: RecordedReply | undefined;
  let week: RecordedReply | undefined;
  let dates: RecordedReply | undefined;
  return new FixtureFeatureModel({
    calendar_create: (user) => (create ??= recordedCreates(loadRecordedCreates()))(user),
    calendar_prep: (user) => (prep ??= recordedPreps(loadRecordedPreps()))(user),
    calendar_week: (user) => (week ??= recordedWeeks(loadRecordedWeeks()))(user),
    calendar_dates: (user) => (dates ??= recordedDates(loadRecordedDates()))(user),
  });
}
