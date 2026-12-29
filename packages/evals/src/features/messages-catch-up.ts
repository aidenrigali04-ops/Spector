import { CATCH_UP_PROMPT_VERSION, catchUp, type StructuredModel } from "@spector/brain";
import { CATCH_UP_PARTS, type CaughtUp } from "@spector/core/messages";
import { z } from "zod";
import { loadJsonl } from "../datasets";
import { MessagesReadCase } from "./messages-read";
import { caseMeta, type FeatureEval, type FeatureScore } from "./types";

/**
 * Catch me up (`packages/brain/src/features/messages/catch-up.ts`), on invented channels: what's asked of the reader and
 * not of someone else, what's settled and not only proposed, what stands now, and each conversation told apart from the
 * next. The cases are built and checked against their messages in `scripts/features/messages-catch-up.ts`.
 */
export const MESSAGES_CATCH_UP_DATASET = "features/messages-catch-up.jsonl";

const Part = z.enum(CATCH_UP_PARTS);
export const MessagesCatchUpCase = z.object({
  ...caseMeta,
  /** Who has been away. */
  reader: z.string(),
  places: z.array(z.object({ where: z.string(), messages: MessagesReadCase.shape.messages })).min(1),
  expect: z.object({
    /** Patterns, on lower-case text, each in a point of that part there which links to the message that has the words in `from`. */
    says: z.array(z.object({ where: z.string(), part: z.array(Part).min(1), pattern: z.string(), from: z.string() })).default([]),
    /** What no point may say: there, or in that part of it. */
    never: z.array(z.object({ where: z.string(), part: Part.optional(), pattern: z.string() })).default([]),
    /** Conversations with nothing worth telling. */
    quiet: z.array(z.string()).default([]),
  }),
});
export type MessagesCatchUpCase = z.infer<typeof MessagesCatchUpCase>;

export function loadMessagesCatchUpCases(): MessagesCatchUpCase[] {
  const { cases, errors } = loadJsonl(MESSAGES_CATCH_UP_DATASET, MessagesCatchUpCase);
  if (errors.length) throw new Error(`${MESSAGES_CATCH_UP_DATASET}: ${errors.join("; ")}`);
  return cases;
}

const flat = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'");

export async function runMessagesCatchUpCase(c: MessagesCatchUpCase, model: StructuredModel): Promise<readonly CaughtUp[] | null> {
  return (await catchUp({ reader: c.reader, places: c.places.map((p) => ({ id: p.where, where: p.where, of: p.messages.length, messages: p.messages })) }, model))?.places ?? null;
}

export function scoreMessagesCatchUpCase(c: MessagesCatchUpCase, got: readonly CaughtUp[] | null): FeatureScore {
  if (!got) return { pass: false, why: "refused", got };
  const at = (where: string) => got.find((p) => p.where === where)?.points ?? [];
  const wrong = [
    ...c.expect.says.flatMap(({ where, part, pattern, from }) => {
      const said = at(where).filter((p) => part.some((x) => x === p.part) && new RegExp(pattern).test(flat(p.text)));
      if (!said.length) return [`didn't say in ${where}, as ${part.join(" or ")}: ${pattern}`];
      return said.some((p) => p.from.some((m) => flat(m.text).includes(flat(from)))) ? [] : [`said ${pattern} in ${where} without linking to "${from}"`];
    }),
    ...c.expect.never.flatMap(({ where, part, pattern }) =>
      at(where)
        .filter((p) => (!part || p.part === part) && new RegExp(pattern).test(flat(p.text)))
        .map((p) => `said in ${where}${part ? `, as ${part}` : ""}: ${p.text}`),
    ),
    ...c.expect.quiet.flatMap((where) => (at(where).length ? [`told of ${where}: ${at(where)[0]!.text}`] : [])),
    ...got.flatMap((p) => (p.dropped ? [`${p.dropped} in ${p.where} rest on no message there`] : [])),
    ...got.flatMap((p) => p.points.flatMap((x) => (x.unsure.length ? [`${x.unsure.join(", ")} isn't in the messages it links to`] : []))),
  ];
  return wrong.length ? { pass: false, why: wrong.join(" | "), got } : { pass: true, why: "says what's new, where it was said", got };
}

export const messagesCatchUp: FeatureEval = {
  name: "messages-catch-up",
  promptVersion: CATCH_UP_PROMPT_VERSION,
  cases: () => loadMessagesCatchUpCases().map((c) => ({ id: c.id, group: "catch-up", run: async (model) => scoreMessagesCatchUpCase(c, await runMessagesCatchUpCase(c, model)) })),
};
