import { PREP_PARTS } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import { RawCalendarCreate } from "./create";
import type { RawCalendarPrep } from "./prep";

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
  [...user.matchAll(/^<record n="(\d+)" kind="(\w+)" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), kind: m[2]!, title: unescaped(m[3]!), text: unescaped(`${m[3]} ${m[4]}`) }));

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

/** What answers in Calendar on a local copy. Reads the recordings on first use. */
export function calendarFixtureModel(): FixtureFeatureModel {
  let create: RecordedReply | undefined;
  let prep: RecordedReply | undefined;
  return new FixtureFeatureModel({
    calendar_create: (user) => (create ??= recordedCreates(loadRecordedCreates()))(user),
    calendar_prep: (user) => (prep ??= recordedPreps(loadRecordedPreps()))(user),
  });
}
