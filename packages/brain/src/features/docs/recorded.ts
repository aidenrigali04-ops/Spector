import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawReading } from "../reading";
import type { RawRewrite } from "./rewrite";

/**
 * The Docs assistant's recorded answers (`packages/evals/fixtures/features/docs-read.json`). A recording is for a document
 * that has the words in `when`, and names passages, and the firm's records, by words they hold, not by place, so an
 * edit above them changes nothing. A document nobody recorded a summary of gets a stand-in made of its own first lines.
 */
const RecordedReading = z.object({
  /** The question; null for a summary. */
  question: z.string().nullable(),
  when: z.string(),
  found: z.boolean(),
  points: z.array(z.object({ text: z.string(), from: z.array(z.string()) })),
});
export type RecordedReading = z.infer<typeof RecordedReading>;

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** Words without the tags that mark what's only suggested. */
const untagged = (s: string) => s.replace(/<\/?(?:ins|del)>/g, "").trim();

/** The passages in a turn, as the prompt numbers them, without their tags. */
function passagesIn(user: string): { n: number; heading: boolean; text: string }[] {
  const document = user.slice(0, user.lastIndexOf("</document>"));
  return [...document.matchAll(/^<p n="(\d+)"([^>]*)>([\s\S]*?)<\/p>$/gm)].map((m) => ({
    n: Number(m[1]),
    heading: m[2]!.includes('heading="true"'),
    text: untagged(m[3]!.replace(/<note>[\s\S]*?<\/note>/g, "")),
  }));
}

/** The firm's records in a turn, by the numbers the prompt gave them. */
const recordsIn = (user: string) =>
  [...user.slice(user.lastIndexOf("</document>")).matchAll(/^<record n="(\d+)" kind="\w+" title="([^"]*)" of="[^"]*">([\s\S]*?)<\/record>$/gm)].map((m) => ({ n: Number(m[1]), text: `${m[2]} ${m[3]}` }));

export function recordedReadings(recordings: readonly RecordedReading[]): { docs_ask: RecordedReply; docs_summarize: RecordedReply } {
  const reply = (user: string, question: string | null): RawReading | null => {
    const passages = passagesIn(user);
    const has = (words: string) => passages.filter((p) => plain(p.text).includes(plain(words)));
    const recorded = recordings.find((r) => (r.question === null ? question === null : question !== null && plain(r.question) === plain(question)) && has(r.when).length > 0);
    if (!recorded) return null;
    const held = (words: string) => [...has(words), ...recordsIn(user).filter((r) => plain(r.text).includes(plain(words)))].slice(0, 1).map((h) => h.n);
    return { found: recorded.found, points: recorded.points.map((p) => ({ text: p.text, passages: p.from.flatMap(held) })) };
  };
  return {
    docs_ask: (user) => {
      const question = user.slice(user.lastIndexOf("<question>") + "<question>".length, user.lastIndexOf("</question>"));
      return reply(user, question) ?? selectedStandIn(user);
    },
    docs_summarize: (user) => reply(user, null) ?? standIn(user),
  };
}

/** A question about a selection nobody recorded: the first sentence selected, pointing to the passage it's in. Else none. */
function selectedStandIn(user: string): RawReading | null {
  const about = /<selected>([\s\S]*?)<\/selected>\n<question>/.exec(user.slice(user.lastIndexOf("</document>")))?.[1];
  const line = about && untagged(about.split("\n")[0]!);
  const from = line && passagesIn(user).find((p) => plain(p.text).includes(plain(line)));
  return from ? { found: true, points: [{ text: (FIRST_SENTENCE.exec(line)?.[0] ?? line).slice(0, 300), passages: [from.n] }] } : null;
}

const STAND_IN_POINTS = 5;
const FIRST_SENTENCE = /^[\s\S]*?[.!?](?=\s|$)/;

/** The first sentence of the first few paragraphs, each pointing to its own: a shape to look at, not a summary. */
function standIn(user: string): RawReading {
  const points = passagesIn(user)
    .filter((p) => !p.heading && p.text.length > 40)
    .slice(0, STAND_IN_POINTS)
    .map((p) => ({ text: (FIRST_SENTENCE.exec(p.text)?.[0] ?? p.text).slice(0, 300), passages: [p.n] }));
  const first = passagesIn(user)[0];
  return { found: true, points: points.length ? points : first ? [{ text: first.text, passages: [first.n] }] : [] };
}

/**
 * A recorded rewrite (`packages/evals/fixtures/features/docs-rewrite.json`), for a selection that has the words in
 * `when`: each passage's new words, in order, with `<keep/>` where a kept thing goes.
 */
const RecordedRewrite = z.object({
  how: z.string(),
  when: z.string(),
  can: z.boolean().default(true),
  why: z.string().default(""),
  passages: z.array(z.string()).default([]),
});
export type RecordedRewrite = z.infer<typeof RecordedRewrite>;

/** Plain swaps that stand in for a rewrite nobody recorded: a shape to look at, not an edit. */
const SWAPS: readonly [RegExp, string][] = [
  [/\bprior to\b/g, "before"],
  [/\bin the event that\b/g, "if"],
  [/\bIn the event that\b/g, "If"],
  [/\bpursuant to\b/g, "under"],
  [/\bin order to\b/g, "to"],
  [/\bshall not\b/g, "must not"],
  [/\bshall\b/g, "must"],
];

export function recordedRewrites(recordings: readonly RecordedRewrite[]): RecordedReply {
  return (user): RawRewrite | null => {
    const at = user.lastIndexOf("<rewrite how=");
    const how = /^<rewrite how="(\w+)">/.exec(user.slice(at))?.[1];
    const given = [...user.slice(at).matchAll(/^<passage n="(\d+)">([\s\S]*?)<\/passage>$/gm)].map((m) => ({
      n: Number(m[1]),
      text: m[2]!.replace(/<keep n="(\d+)">[^<]*<\/keep>/g, '<keep n="$1"/>'),
    }));
    if (!how || !given.length) return null;
    const recorded = recordings.find((r) => r.how === how && given.some((g) => plain(g.text).includes(plain(r.when))));
    if (!recorded) return { can: true, why: "", passages: given.map((g) => ({ n: g.n, text: SWAPS.reduce((words, [from, to]) => words.replace(from, to), g.text) })) };
    if (!recorded.can) return { can: false, why: recorded.why, passages: [] };
    return {
      can: true,
      why: "",
      passages: given.map((g, i) => {
        const keeps = g.text.match(/<keep n="\d+"\/>/g) ?? [];
        let k = 0;
        return { n: g.n, text: (recorded.passages[i] ?? g.text).replace(/<keep\/>/g, () => keeps[k++] ?? "") };
      }),
    };
  };
}

export const loadRecordedReadings = (): RecordedReading[] => z.array(RecordedReading).parse(readRecording("docs-read"));
export const loadRecordedRewrites = (): RecordedRewrite[] => z.array(RecordedRewrite).parse(readRecording("docs-rewrite"));

/** What answers the Docs features on a local copy. Reads the recordings on first use. */
export function docsFixtureModel(): FixtureFeatureModel {
  let readings: ReturnType<typeof recordedReadings> | undefined;
  let rewrites: RecordedReply | undefined;
  const read = () => (readings ??= recordedReadings(loadRecordedReadings()));
  return new FixtureFeatureModel({
    docs_ask: (user) => read().docs_ask(user),
    docs_summarize: (user) => read().docs_summarize(user),
    docs_rewrite: (user) => (rewrites ??= recordedRewrites(loadRecordedRewrites()))(user),
  });
}
