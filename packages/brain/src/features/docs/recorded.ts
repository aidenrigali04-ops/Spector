import { z } from "zod";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawReading } from "../reading";

/**
 * The Docs assistant's recordings (`packages/evals/fixtures/features/docs-read.json`). A recording is for a document
 * that has the words in `when`, and names passages by words they hold, not by place, so an edit above them changes
 * nothing. A document nobody recorded a summary of gets a stand-in made of its own first lines.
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

/** The passages in a turn, as the prompt numbers them, without their tags. */
function passagesIn(user: string): { n: number; heading: boolean; text: string }[] {
  const document = user.slice(0, user.lastIndexOf("</document>"));
  return [...document.matchAll(/^<p n="(\d+)"([^>]*)>([\s\S]*?)<\/p>$/gm)].map((m) => ({
    n: Number(m[1]),
    heading: m[2]!.includes('heading="true"'),
    text: m[3]!.replace(/<note>[\s\S]*?<\/note>/g, "").replace(/<\/?(?:ins|del)>/g, "").trim(),
  }));
}

export function recordedReadings(recordings: readonly RecordedReading[]): { docs_ask: RecordedReply; docs_summarize: RecordedReply } {
  const reply = (user: string, question: string | null): RawReading | null => {
    const passages = passagesIn(user);
    const has = (words: string) => passages.filter((p) => plain(p.text).includes(plain(words)));
    const recorded = recordings.find((r) => (r.question === null ? question === null : question !== null && plain(r.question) === plain(question)) && has(r.when).length > 0);
    if (!recorded) return null;
    return { found: recorded.found, points: recorded.points.map((p) => ({ text: p.text, passages: p.from.flatMap((words) => has(words).slice(0, 1).map((h) => h.n)) })) };
  };
  return {
    docs_ask: (user) => {
      const question = user.slice(user.lastIndexOf("<question>") + "<question>".length, user.lastIndexOf("</question>"));
      return reply(user, question);
    },
    docs_summarize: (user) => reply(user, null) ?? standIn(user),
  };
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

export const loadRecordedReadings = (): RecordedReading[] => z.array(RecordedReading).parse(readRecording("docs-read"));

/** What answers the assistant on a local copy. Reads the recordings on first use. */
export function docsFixtureModel(): FixtureFeatureModel {
  let replies: ReturnType<typeof recordedReadings> | undefined;
  const loaded = () => (replies ??= recordedReadings(loadRecordedReadings()));
  return new FixtureFeatureModel({ docs_ask: (user) => loaded().docs_ask(user), docs_summarize: (user) => loaded().docs_summarize(user) });
}
