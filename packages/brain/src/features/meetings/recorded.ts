import { MEETING_PARTS } from "@spector/core/meetings";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawMeetingAnswer, RawMeetingSummary } from "./read";
import type { RawMeetingRecap } from "./recap";
import type { RawMeetingTasks } from "./tasks";

/**
 * Meetings' recordings (`packages/evals/fixtures/features/meetings-*.json`). A recording is for a meeting whose notes, or
 * records, hold the words in `when`, and names lines and records by words they hold, not by place. A point whose lines
 * aren't all in what was given is left out of a reply, so a note the model wasn't given can't come back from here.
 */
const RecordedMeeting = z.object({
  /** The question; null for a summary. */
  question: z.string().nullable(),
  when: z.string(),
  found: z.boolean(),
  points: z.array(z.object({ text: z.string(), from: z.array(z.string()), part: z.enum(MEETING_PARTS).optional() })),
});
export type RecordedMeeting = z.infer<typeof RecordedMeeting>;

const RecordedMeetingTasks = z.object({
  when: z.string(),
  items: z.array(z.object({ text: z.string(), from: z.array(z.string()), words: z.string().optional(), who: z.string().nullable(), due: z.string().nullable(), whose: z.enum(["firm", "client"]) })),
});
export type RecordedMeetingTasks = z.infer<typeof RecordedMeetingTasks>;

const RecordedRecap = z.object({ when: z.string(), points: z.array(z.object({ text: z.string(), from: z.array(z.string()) })), leftOut: z.array(z.string()) });
export type RecordedRecap = z.infer<typeof RecordedRecap>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");

interface Numbered {
  n: number;
  heading: boolean;
  text: string;
}
/** The lines in a turn, as the prompt numbers them. */
const linesIn = (user: string): Numbered[] =>
  [...user.slice(0, user.lastIndexOf("</meeting>")).matchAll(/^<p n="(\d+)"([^>]*)>([\s\S]*?)<\/p>$/gm)].map((m) => ({
    n: Number(m[1]),
    heading: m[2]!.includes('heading="true"'),
    text: unescaped(m[3]!).trim(),
  }));

/** The firm's records in a turn, by the numbers the prompt gave them. */
const recordsIn = (user: string) =>
  [...user.slice(user.lastIndexOf("</meeting>")).matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), text: unescaped(`${m[2]} ${m[3]}`) }));

/** The first of what was given that holds the words: a line before a record. */
const holder = (given: readonly { n: number; text: string }[]) => (words: string) => given.find((it) => plain(it.text).includes(plain(words)))?.n;
const numbered = <T extends { from: string[] }>(points: readonly T[], held: (words: string) => number | undefined) =>
  points.flatMap((point) => {
    const passages = point.from.map(held);
    return passages.every((n) => n !== undefined) ? [{ point, passages: passages as number[] }] : [];
  });

const STAND_IN_POINTS = 4;

export function recordedMeetings(recordings: readonly RecordedMeeting[]): { meetings_ask: RecordedReply; meetings_summarize: RecordedReply } {
  const found = (user: string, question: string | null) => {
    const held = holder([...linesIn(user), ...recordsIn(user)]);
    const recorded = recordings.find((r) => (r.question === null ? question === null : question !== null && plain(r.question) === plain(question)) && held(r.when) !== undefined);
    return recorded && { found: recorded.found, points: numbered(recorded.points, held).map(({ point, passages }) => ({ part: point.part, text: point.text, passages })) };
  };
  return {
    meetings_ask: (user): RawMeetingAnswer | null => {
      const it = found(user, unescaped(user.slice(user.lastIndexOf("<question>") + "<question>".length, user.lastIndexOf("</question>"))));
      return it ? { found: it.found, points: it.points.map(({ text, passages }) => ({ text, passages })) } : null;
    },
    meetings_summarize: (user): RawMeetingSummary => {
      const it = found(user, null);
      const part = (name: (typeof MEETING_PARTS)[number]) => (it?.points ?? []).filter((p) => (p.part ?? "said") === name).map(({ text, passages }) => ({ text, passages }));
      // Notes nobody recorded a summary of: their own first lines, a shape to look at and not a summary.
      const own = it ? part("said") : linesIn(user).filter((l) => l.text && !l.heading).slice(0, STAND_IN_POINTS).map((l) => ({ text: l.text.slice(0, 300), passages: [l.n] }));
      return { decided: part("decided"), next: part("next"), open: part("open"), said: own };
    },
  };
}

/** Notes nobody recorded leave nothing to do. */
export function recordedMeetingTasks(recordings: readonly RecordedMeetingTasks[]): RecordedReply {
  return (user): RawMeetingTasks => {
    const lines = linesIn(user);
    const held = holder(lines);
    const recorded = recordings.find((r) => held(r.when) !== undefined);
    return {
      items: numbered(recorded?.items ?? [], held).map(({ point: { text, words, who, due, whose }, passages }) => ({ text, passages, words: words ?? lines.find((l) => l.n === passages[0])!.text, who, when: due, whose })),
    };
  };
}

/** Notes nobody recorded a recap of have nothing for the client. */
export function recordedRecaps(recordings: readonly RecordedRecap[]): RecordedReply {
  return (user): RawMeetingRecap => {
    const held = holder(linesIn(user));
    const recorded = recordings.find((r) => held(r.when) !== undefined);
    const points = numbered(recorded?.points ?? [], held).map(({ point, passages }) => ({ text: point.text, passages }));
    return { found: points.length > 0, points, leftOut: (recorded?.leftOut ?? []).flatMap((words) => held(words) ?? []) };
  };
}

export const loadRecordedMeetings = (): RecordedMeeting[] => z.array(RecordedMeeting).parse(readRecording("meetings-read"));
export const loadRecordedMeetingTasks = (): RecordedMeetingTasks[] => z.array(RecordedMeetingTasks).parse(readRecording("meetings-tasks"));
export const loadRecordedRecaps = (): RecordedRecap[] => z.array(RecordedRecap).parse(readRecording("meetings-recap"));

/** What answers in Meetings on a local copy. Reads the recordings on first use. */
export function meetingsFixtureModel(): FixtureFeatureModel {
  let replies: ReturnType<typeof recordedMeetings> | undefined;
  const loaded = () => (replies ??= recordedMeetings(loadRecordedMeetings()));
  return new FixtureFeatureModel({
    meetings_ask: (user) => loaded().meetings_ask(user),
    meetings_summarize: (user) => loaded().meetings_summarize(user),
    meetings_tasks: (user) => recordedMeetingTasks(loadRecordedMeetingTasks())(user),
    meetings_recap: (user) => recordedRecaps(loadRecordedRecaps())(user),
  });
}
