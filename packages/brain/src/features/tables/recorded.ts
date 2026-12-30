import { z } from "zod";
import { escapeText } from "../../citecheck/prompts/escape";
import { FixtureFeatureModel, readRecording, type RecordedReply } from "../fixture";
import type { RawTableFill } from "./fill";

/**
 * Recorded answers (`packages/evals/fixtures/features/tables-fill.json`): what a question that has the words in `asks`
 * is answered with, in a document that has the passage. A question nobody recorded, or whose passage isn't there, has no
 * answer, as with a model that finds none.
 */
const RecordedTableAnswer = z.object({ asks: z.string(), passage: z.string(), answer: z.string() });
export type RecordedTableAnswer = z.infer<typeof RecordedTableAnswer>;
export const loadRecordedTableAnswers = (): RecordedTableAnswer[] => z.array(RecordedTableAnswer).parse(readRecording("tables-fill"));

export const recordedTableAnswers =
  (recordings: readonly RecordedTableAnswer[]): RecordedReply =>
  (user): RawTableFill => {
    const pages = [...user.matchAll(/^<page n="(\d+)">\n([\s\S]*?)\n<\/page>$/gm)].map((m) => ({ page: Number(m[1]), text: m[2]! }));
    const questions = [...user.matchAll(/^<question n="(\d+)" type="\w+">([\s\S]*?)<\/question>$/gm)].map((m) => ({ question: Number(m[1]), text: m[2]! }));
    return {
      answers: questions.flatMap(({ question, text }) =>
        recordings
          .filter((r) => text.toLowerCase().includes(r.asks.toLowerCase()))
          .flatMap(({ passage, answer }) => pages.filter((p) => p.text.includes(escapeText(passage, []))).slice(0, 1).map(({ page }) => ({ question, page, passage, answer }))),
      ),
    };
  };

/** What answers in Review Tables on a local copy. Reads the recordings on first use. */
export function tablesFixtureModel(): FixtureFeatureModel {
  let answers: RecordedReply | undefined;
  return new FixtureFeatureModel({ review_tables_fill: (user) => (answers ??= recordedTableAnswers(loadRecordedTableAnswers()))(user) });
}
