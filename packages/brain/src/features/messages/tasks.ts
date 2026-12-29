import type { ToDo } from "@spector/core/messages";
import { z } from "zod";
import { BRAIN_PROFILES } from "../../profiles";
import type { SystemLayer } from "../../prompt";
import { BrainError, type StructuredModel } from "../../providers/types";
import { isFull, reading } from "../reading";
import { conversationGiven, layers, linked, passages, THE_CONVERSATION, type ConversationInput } from "./read";

/**
 * Action items (M3 Slice 6): what's still to be done in a conversation, for a person to make tasks of. The model says
 * what, who and the words for when. Who that is in the firm, and what day the words come to, is worked out in code
 * (`daySaid`), and what the messages don't say stays empty.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const TASKS_PROMPT_VERSION = "2026-12-28.1";

export const TASKS_MAX = 12;

const PLAYBOOK = `# Role: Action item finder (prompt v${TASKS_PROMPT_VERSION})
Someone at a law firm wants what still has to be done, from a conversation they are in, so they can make tasks of it.

${THE_CONVERSATION}

## The items
- An item is something a person was asked to do, or said they would do, that no later message says is done, dropped or refused. An opinion, a proposal nobody took up, a question that only wants an answer in the conversation, and a thing already done are not items.
- text is what has to be done, in one short line that begins with a verb ("Send the amendment back at $13,900"). Leave out who does it and when: they have their own places. Give figures, names and defined terms exactly as the messages have them.
- passages lists the n of the message that asks for it or promises it, then of any other it rests on: the one in which someone takes it on, or its date is set or moved. An item that rests on no message is thrown away, so do not write one.
- owner is who has it: a name exactly as by, or the words of one of those messages, has it. "I" is the person in by. owner is null when nobody has it, when everyone was asked, and when it is not clear who was.
- when is the words that say by when, copied exactly from one of those messages ("by Thursday", "before the hearing"). When a later message moves it, copy the later one's. Do not work out a date. when is null when no message says.
- deadline is true only when a court, an agency or a rule sets the date: something to be filed, served or answered by a day, or a hearing to attend. What colleagues promise each other is not a deadline.
- One item for each thing to do, in the order they came up. Never the same thing twice. At most ${TASKS_MAX}, the ones that matter most to the work.
- When nothing is left to do, items is empty. Never write an item to have one, and add none of your own: no advice, and nothing the messages do not ask for.
- Do not name or describe any AI system.`;

export const tasksLayers = (): SystemLayer[] => layers(PLAYBOOK);

export const RawTasks = z.object({
  items: z.array(z.object({ text: z.string(), passages: z.array(z.number()), owner: z.string().nullable(), when: z.string().nullable(), deadline: z.boolean() })).max(TASKS_MAX * 3),
});
export type RawTasks = z.infer<typeof RawTasks>;

/** `since` is as in a `ConversationReading`. */
export type FoundTasks = { status: "found"; items: ToDo[]; dropped: number; full?: true; since: string | null } | { status: "empty" } | { status: "refused" };

const flat = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** Whether it's said there word for word, and not as a part of a longer word. */
const says = (text: string, words: string) => {
  const [all, some] = [` ${flat(text)} `, flat(words)];
  for (let at = all.indexOf(some); some && at > 0; at = all.indexOf(some, at + 1)) if (!/[\p{L}\p{N}]/u.test(all[at - 1]!) && !/[\p{L}\p{N}]/u.test(all[at + some.length]!)) return true;
  return false;
};

/** Finds what's still to be done. Throws a `BrainError` when the call fails. */
export async function findTasks(input: ConversationInput, model: StructuredModel, thread = false): Promise<FoundTasks> {
  const it = conversationGiven(input, thread);
  if ("stop" in it) return { status: "empty" };
  const profile = BRAIN_PROFILES.lyxe;
  let raw: RawTasks;
  try {
    raw = (
      await model.generate({
        binding: profile.composer,
        system: tasksLayers(),
        user: [it.block, { type: "text", text: "List what still has to be done." }],
        schema: RawTasks,
        maxTokens: profile.composerMaxTokens,
        ...(input.signal ? { signal: input.signal } : {}),
        context: { ...input.context, purpose: "messages_tasks" },
      })
    ).data;
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") return { status: "refused" };
    throw err;
  }
  const from = passages(it.given);
  const items: ToDo[] = [];
  let dropped = 0;
  for (const { text, passages: named, owner, when, deadline } of raw.items) {
    if (!text.trim()) continue;
    const read = reading({ found: true, points: [{ text, passages: named }] }, from, 1);
    if (read.status !== "answered") {
      dropped += 1;
      continue;
    }
    if (items.length === TASKS_MAX) break;
    const [said] = linked(read.points, it.given);
    if (!said) continue;
    // It becomes a title, which has no full stop.
    const line = said.text.replace(/\.$/, "");
    if (items.some((x) => flat(x.text) === flat(line) && x.from[0]!.id === said.from[0]!.id)) continue;
    // Who and when hold only as its own messages have them.
    const its = said.from.map((l) => it.given.find((m) => m.id === l.id)!);
    // Said twice, the later one is what stands.
    const whenIn = when ? it.given.findLast((m) => its.includes(m) && says(m.text, when)) : undefined;
    items.push({
      text: line,
      from: said.from,
      unsure: said.unsure,
      owner: owner && its.some((m) => says(m.by, owner) || says(m.text, owner)) ? owner.trim() : null,
      when: whenIn ? when!.trim() : null,
      whenIn: whenIn?.id ?? null,
      deadline,
    });
  }
  return { status: "found", items, dropped, ...isFull([raw.items], TASKS_MAX), since: it.since };
}
