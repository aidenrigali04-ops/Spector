import { fillTable, TABLE_FILL_PROMPT_VERSION, tablePagesRead, type StructuredModel, type TableFound } from "@spector/brain";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * A document's answers to a review table's questions (`packages/brain/src/features/tables/fill.ts`), on invented
 * documents: each question that a page answers gets that answer with its passage, and one that no page answers gets
 * none, however likely an answer would be. The cases are built and checked against their own pages in
 * `scripts/features/tables-fill.ts`.
 */
export const TABLES_FILL_DATASET = "features/tables-fill.jsonl";

const ANSWER_TYPES = ["text", "yes_no", "date", "number", "choice"] as const;

/** What a question is to get. `answer` is the cell's value, and for words, every one of `has` is in the answer. `rests`: words the passage has. `others`: pages that say something else. */
const Expected = z.discriminatedUnion("status", [
  z.object({ status: z.literal("found"), answer: z.string().optional(), has: z.array(z.string()).optional(), page: z.number(), rests: z.string(), others: z.array(z.number()).optional() }),
  z.object({ status: z.literal("not_found") }),
]);

export const TablesFillCase = z.object({
  ...caseMeta,
  name: z.string(),
  pages: z.array(z.object({ pageNo: z.number(), text: z.string(), quality: z.string() })).min(1),
  questions: z.array(z.object({ question: z.string(), type: z.enum(ANSWER_TYPES), choices: z.array(z.string()).nullable() })).min(1),
  expect: z.array(Expected).min(1),
});
export type TablesFillCase = z.infer<typeof TablesFillCase>;

export function loadTablesFillCases(): TablesFillCase[] {
  const { cases, errors } = loadJsonl(TABLES_FILL_DATASET, TablesFillCase);
  if (errors.length) throw new Error(`${TABLES_FILL_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runTablesFillCase = (c: TablesFillCase, model: StructuredModel): Promise<TableFound[] | null> =>
  fillTable({ name: c.name, pages: tablePagesRead(c.pages).given, questions: c.questions }, model);

const plain = (s: string) => s.replace(/\s+/g, " ").toLowerCase();

export function scoreTablesFillCase(c: TablesFillCase, got: TableFound[] | null): FeatureScore {
  const out = (pass: boolean, why: string): FeatureScore => ({ pass, why, got });
  if (!got) return out(false, "came back refused");
  const wrong = c.expect.flatMap((want, i): string[] => {
    const found = got[i]!;
    const says = (why: string) => [`${c.questions[i]!.question} ${why}`];
    if (want.status === "not_found") return found.status === "not_found" ? [] : says(found.status === "found" ? `got “${found.answer.answer}”, and no page says it` : "got an answer that isn't on its page");
    if (found.status !== "found") return says(found.status === "not_found" ? `is answered on page ${want.page}, and wasn't found` : "got an answer that isn't on its page");
    const { answer, pageNo, start, end, others } = found.answer;
    const passage = c.pages.find((p) => p.pageNo === pageNo)!.text.slice(start, end);
    if (want.answer !== undefined && answer !== want.answer) return says(`got “${answer}”, not “${want.answer}”`);
    const lacks = (want.has ?? []).filter((words) => !plain(answer).includes(plain(words)));
    if (lacks.length) return says(`got “${answer}”, without “${lacks.join("”, “")}”`);
    if (pageNo !== want.page || !plain(passage).includes(plain(want.rests))) return says(`rests on “${passage}” on page ${pageNo}`);
    if (want.others && String(others) !== String(want.others)) return says(others.length ? `names pages ${others.join(", ")} as saying something else` : `doesn't say that page ${want.others.join(", ")} says something else`);
    return [];
  });
  return wrong.length ? out(false, wrong.join(" | ")) : out(true, "each question has what the pages say, and nothing they don't");
}

export const tablesFill: FeatureEval = {
  name: "tables-fill",
  promptVersion: TABLE_FILL_PROMPT_VERSION,
  cases: () => loadTablesFillCases().map((c) => ({ id: c.id, group: "fill", run: async (model) => scoreTablesFillCase(c, await runTablesFillCase(c, model)) })),
};
