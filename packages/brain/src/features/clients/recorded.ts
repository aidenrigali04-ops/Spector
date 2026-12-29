import { BRIEF_PARTS } from "@spector/core";
import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawClientBrief } from "./brief";

/**
 * Clients' recordings (`packages/evals/fixtures/features/clients-*.json`). A brief is found by whose page it is, and
 * names records by words they hold, not by place: a sentence whose records aren't all in what was given is left out of
 * the reply, so a record the person couldn't read can't come back from here.
 */
const RecordedBrief = z.object({ about: z.string(), points: z.array(z.object({ part: z.enum(BRIEF_PARTS), text: z.string(), from: z.array(z.string()) })) });
export type RecordedBrief = z.infer<typeof RecordedBrief>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const unescaped = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&amp;/g, "&");

const recordsIn = (user: string) =>
  [...user.matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), title: unescaped(m[2]!), kind: m[0].match(/kind="(\w+)"/)![1]!, text: unescaped(`${m[2]} ${m[3]}`) }));

const STAND_IN_KINDS = new Set(["event", "task", "waiting", "promise"]);
const STAND_IN_POINTS = 2;

export function recordedBriefs(recordings: readonly RecordedBrief[]): RecordedReply {
  return (user): RawClientBrief => {
    const given = recordsIn(user);
    const about = unescaped(user.match(/<brief about="([^"]*)"/)?.[1] ?? "");
    const recorded = recordings.find((r) => plain(about).includes(plain(r.about)));
    if (!recorded) {
      // A page nobody recorded a brief of: what's on it by name, a shape to look at and not a brief.
      const own = given.filter((r) => STAND_IN_KINDS.has(r.kind)).slice(0, STAND_IN_POINTS);
      return { next: own.map((r) => ({ text: `${r.title}.`, passages: [r.n] })), waiting: [], changed: [] };
    }
    const part = (name: (typeof BRIEF_PARTS)[number]) =>
      recorded.points.flatMap((p) => {
        const passages = p.from.map((words) => given.find((r) => plain(r.text).includes(plain(words)))?.n);
        return p.part === name && passages.every((n) => n !== undefined) ? [{ text: p.text, passages: passages as number[] }] : [];
      });
    return { next: part("next"), waiting: part("waiting"), changed: part("changed") };
  };
}

export const loadRecordedBriefs = (): RecordedBrief[] => z.array(RecordedBrief).parse(readRecording("clients-brief"));

/** What answers in Clients on a local copy. Reads the recordings on first use. */
export function clientsFixtureModel(): FixtureFeatureModel {
  let brief: RecordedReply | undefined;
  return new FixtureFeatureModel({ clients_brief: (user) => (brief ??= recordedBriefs(loadRecordedBriefs()))(user) });
}
