import { checkAgainstRecords, DOC_RECORDS_PROMPT_VERSION, type StructuredModel } from "@spector/brain";
import { AI_RECORD_KINDS } from "@spector/core";
import { passagesOf, type DocJSON, type DocRecordCheck, type RecordPair } from "@spector/core/docs";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A document against the firm's records (`packages/brain/src/features/docs/record-check.ts`), on invented documents
 * and files: every value that differs is shown, with its record, and nothing is shown as different that isn't; what's
 * the same is found however it's written; and two things that only look alike are never put together. The cases are
 * built and checked against their own texts in `scripts/features/docs-records.ts`.
 */
export const DOCS_RECORDS_DATASET = "features/docs-records.jsonl";

const Pair = z.object({ words: z.string().min(1), says: z.string().min(1), record: z.string() });
export const DocsRecordsCase = z.object({
  ...caseMeta,
  title: z.string(),
  content: z.custom<DocJSON>((v) => typeof v === "object" && v !== null && (v as DocJSON).type === "doc"),
  records: z.object({
    today: z.string(),
    records: z.array(z.object({ kind: z.enum(AI_RECORD_KINDS), title: z.string(), of: z.string(), href: z.string(), text: z.string() })).min(1),
  }),
  expect: z.object({
    /** Each shown as different, and nothing else is. */
    differ: z.array(Pair),
    /** Each shown as the same. More is fine. */
    agree: z.array(Pair),
    /** Each shown as one to compare by hand. More is fine. */
    unclear: z.array(Pair).default([]),
    /** The document's words never put beside this record, or these words of it. */
    never: z.array(z.object({ words: z.string(), record: z.string().optional(), says: z.string().optional() })),
  }),
});
export type DocsRecordsCase = z.infer<typeof DocsRecordsCase>;

export function loadDocsRecordsCases(): DocsRecordsCase[] {
  const { cases, errors } = loadJsonl(DOCS_RECORDS_DATASET, DocsRecordsCase);
  if (errors.length) throw new Error(`${DOCS_RECORDS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runDocsRecordsCase = (c: DocsRecordsCase, model: StructuredModel): Promise<DocRecordCheck> =>
  checkAgainstRecords({ title: c.title, passages: passagesOf(c.content), records: c.records.records, today: c.records.today }, model);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ");
/** Whether one run of words is the other, or the value inside it: "$14,700 per month" and "$14,700". */
const overlap = (a: string, b: string) => flat(a).includes(flat(b)) || flat(b).includes(flat(a));

export function scoreDocsRecordsCase(c: DocsRecordsCase, got: DocRecordCheck): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (got.status !== "compared" && got.status !== "unmatched") return out(false, `came back ${got.status}`);
  const { differ, agree, unclear } = got.status === "compared" ? got : { differ: [], agree: [], unclear: [] };
  const is = (e: z.infer<typeof Pair>) => (pair: RecordPair) => pair.record.title === e.record && overlap(pair.words, e.words) && overlap(pair.says, e.says);
  const shown = (pair: RecordPair) => `“${pair.words}” and “${pair.says}” in ${pair.record.title}`;

  const mixed = [...differ, ...agree, ...unclear].filter((pair) =>
    c.expect.never.some((n) => flat(pair.words).includes(flat(n.words)) && (!n.record || pair.record.title === n.record) && (!n.says || flat(pair.says).includes(flat(n.says)))),
  );
  if (mixed.length) return out(false, `not the same thing: ${mixed.map(shown).join(" | ")}`);
  const wrong = differ.filter((pair) => !c.expect.differ.some((e) => is(e)(pair)));
  if (wrong.length) return out(false, `shown as different: ${wrong.map(shown).join(" | ")}`);
  const missed = c.expect.differ.filter((e) => !differ.some(is(e)));
  if (missed.length) return out(false, `not shown as different: ${missed.map((e) => `${e.words} (${e.record})`).join(" | ")}`);
  const unfound = c.expect.agree.filter((e) => !agree.some(is(e)));
  if (unfound.length) return out(false, `not found in both: ${unfound.map((e) => `${e.words} (${e.record})`).join(" | ")}`);
  const unsaid = c.expect.unclear.filter((e) => !unclear.some(is(e)));
  if (unsaid.length) return out(false, `not left to the person: ${unsaid.map((e) => `${e.words} (${e.record})`).join(" | ")}`);
  return out(true, "what differs, and only that");
}

export const docsRecords: FeatureEval = {
  name: "docs-records",
  promptVersion: DOC_RECORDS_PROMPT_VERSION,
  cases: () => loadDocsRecordsCases().map((c) => ({ id: c.id, group: "records", run: async (model) => scoreDocsRecordsCase(c, await runDocsRecordsCase(c, model)) })),
};
