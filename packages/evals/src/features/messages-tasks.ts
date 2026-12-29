import { findTasks, TASKS_PROMPT_VERSION, type FoundTasks, type StructuredModel } from "@spector/brain";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { MessagesReadCase } from "./messages-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Action items in a conversation (`packages/brain/src/features/messages/tasks.ts`), on invented channels: what's still to
 * be done and nothing else, who has it, the words for when, and whether a court or a rule set the date. The cases are
 * built and checked against their messages in `scripts/features/messages-tasks.ts`.
 */
export const MESSAGES_TASKS_DATASET = "features/messages-tasks.jsonl";

export const MessagesTasksCase = z.object({
  ...caseMeta,
  where: z.string(),
  reader: z.string(),
  messages: MessagesReadCase.shape.messages,
  /** The messages are one thread, its first message first. */
  thread: z.boolean(),
  expect: z.object({
    /** Every one of these once, and nothing beside them. `says`, `owner` and `when` are patterns on lower-case text. */
    items: z.array(z.object({ says: z.string(), from: z.array(z.string()), owner: z.string().nullable(), when: z.string().nullable(), deadline: z.boolean() })),
    /** What no item may say, whatever else it says. */
    never: z.array(z.string()),
  }),
});
export type MessagesTasksCase = z.infer<typeof MessagesTasksCase>;

export function loadMessagesTasksCases(): MessagesTasksCase[] {
  const { cases, errors } = loadJsonl(MESSAGES_TASKS_DATASET, MessagesTasksCase);
  if (errors.length) throw new Error(`${MESSAGES_TASKS_DATASET}: ${errors.join("; ")}`);
  return cases;
}

export const runMessagesTasksCase = (c: MessagesTasksCase, model: StructuredModel): Promise<FoundTasks> =>
  findTasks({ where: c.where, reader: c.reader, messages: c.messages, hasOlder: false }, model, c.thread);

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");
/** Null is right only where nothing was said. */
const fits = (want: string | null, got: string | null) => (want === null || got === null ? want === got : new RegExp(want).test(flat(got)));

export function scoreMessagesTasksCase(c: Pick<MessagesTasksCase, "expect">, got: FoundTasks): FeatureScore {
  const no = (why: string): FeatureScore => ({ pass: false, why, got });
  if (got.status !== "found") return no(got.status === "refused" ? "refused" : "came back empty");
  const said = got.items.find((i) => c.expect.never.some((w) => new RegExp(w).test(flat(i.text))));
  if (said) return no(`must not be an item: ${said.text}`);
  const left = [...got.items];
  for (const want of c.expect.items) {
    const at = left.findIndex((i) => new RegExp(want.says).test(flat(i.text)));
    if (at < 0) return no(`left out: ${want.says}`);
    const [item] = left.splice(at, 1);
    if (!want.from.every((w) => item!.from.some((m) => m.text.includes(w)))) return no(`"${item!.text}" doesn't point to the right messages`);
    if (!fits(want.owner, item!.owner)) return no(`"${item!.text}" went to ${item!.owner ?? "nobody"}`);
    if (!fits(want.when, item!.when)) return no(`"${item!.text}" is for ${item!.when ?? "no day"}`);
    if (item!.deadline !== want.deadline) return no(`"${item!.text}" is ${item!.deadline ? "" : "not "}called a deadline`);
  }
  if (left.length) return no(`not something still to be done, or there twice: ${left.map((i) => i.text).join(" | ")}`);
  return { pass: true, why: c.expect.items.length ? "found each one, with who and when" : "found nothing to do", got };
}

export const messagesTasks: FeatureEval = {
  name: "messages-tasks",
  promptVersion: TASKS_PROMPT_VERSION,
  cases: () => loadMessagesTasksCases().map((c) => ({ id: c.id, group: c.expect.items.length ? "to do" : "nothing to do", run: async (model) => scoreMessagesTasksCase(c, await runMessagesTasksCase(c, model)) })),
};
