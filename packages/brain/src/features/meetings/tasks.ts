import { MEETING_TASKS_MAX, type NotedTask } from "@spector/core/meetings";
import { z } from "zod";
import { BRAIN_PROFILES } from "../../profiles";
import type { SystemLayer } from "../../prompt";
import { BrainError, type StructuredModel } from "../../providers/types";
import { isFull, reading } from "../reading";
import { inNotes, meetingGiven, meetingLayers, THE_NOTES, type MeetingInput } from "./read";

/**
 * What a meeting's notes leave to be done (M7, AI from the typed notes), for a person to make tasks of. The model says
 * what, who, the words for when and whose promise it is. Who that is in the firm, and what day the words come to, is
 * worked out in code, and what the notes don't say stays empty.
 */

/** Bump on any change to the text below, and add a line to ../VERSIONS.md. */
export const MEETING_TASKS_PROMPT_VERSION = "2026-12-29.1";

const PLAYBOOK = `# Role: Meeting task finder (prompt v${MEETING_TASKS_PROMPT_VERSION})
Someone at a law firm wants what a meeting left to be done, from the notes typed at it, so they can make tasks of it.

${THE_NOTES}

## The items
- An item is something the firm or its client said they would do, or was asked to do. What was only discussed, a question that is still open, a line that is ticked off or crossed out, and a thing already done are not items. What opposing counsel, a court or anyone else is to do is not an item, unless someone at the firm is to follow it up: then the item is the following up.
- text is what has to be done, in one short line that begins with a verb ("Send the signed delivery receipts"). Leave out who does it and when: they have their own places. Give figures, names and defined terms exactly as the notes have them.
- passages lists the n of the line that says it, then of any other it rests on. An item that rests on no line is thrown away, so do not write one.
- words is this item's part of that first line, copied exactly: the whole line when the line says one thing to do, and only the part about this item when it says more than one.
- who is who has it: a name exactly as by, <details> or one of those lines has it. "I" is the person in by. who is null when the notes do not say, and when everyone was asked.
- when is the words that say by when, copied exactly from one of those lines ("by Friday", "before the hearing"). Do not work out a date. when is null when the notes do not say.
- whose is "client" when the client, or someone on the client's side, is the one to do it, and "firm" otherwise.
- One item for each thing to do, in the order of the notes. When two people's notes say the same thing, write it once and list both lines. At most ${MEETING_TASKS_MAX}, the ones that matter most to the work.
- When nothing is left to do, items is empty. Never write an item to have one, and add none of your own: no advice, and nothing the notes do not say.
- Do not name or describe any AI system.`;

export const meetingTasksLayers = (): SystemLayer[] => meetingLayers(PLAYBOOK);

export const RawMeetingTasks = z.object({
  items: z
    .array(z.object({ text: z.string(), passages: z.array(z.number()), words: z.string(), who: z.string().nullable(), when: z.string().nullable(), whose: z.enum(["firm", "client"]) }))
    .max(MEETING_TASKS_MAX * 3),
});
export type RawMeetingTasks = z.infer<typeof RawMeetingTasks>;

export type FoundMeetingTasks = { status: "found"; items: NotedTask[]; dropped: number; full?: true } | { status: "empty" } | { status: "too_long" } | { status: "refused" };

const flat = (s: string) => s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** Whether it's there word for word, and not as a part of a longer word. */
const says = (text: string, words: string) => {
  const [all, some] = [` ${flat(text)} `, flat(words)];
  for (let at = all.indexOf(some); some && at > 0; at = all.indexOf(some, at + 1)) if (!/[\p{L}\p{N}]/u.test(all[at - 1]!) && !/[\p{L}\p{N}]/u.test(all[at + some.length]!)) return true;
  return false;
};

/** Finds what the notes leave to be done. Throws a `BrainError` when the call fails. */
export async function findMeetingTasks(input: MeetingInput, model: StructuredModel): Promise<FoundMeetingTasks> {
  const it = meetingGiven(input);
  if ("stop" in it) return { status: it.stop.status === "too_long" ? "too_long" : "empty" };
  const profile = BRAIN_PROFILES.lyxe;
  let raw: RawMeetingTasks;
  try {
    raw = (
      await model.generate({
        binding: profile.composer,
        system: meetingTasksLayers(),
        user: [it.block, { type: "text", text: "List what the notes leave to be done." }],
        schema: RawMeetingTasks,
        maxTokens: profile.composerMaxTokens,
        ...(input.signal ? { signal: input.signal } : {}),
        context: { ...input.context, purpose: "meetings_tasks" },
      })
    ).data;
  } catch (err) {
    if (err instanceof BrainError && err.code === "refusal") return { status: "refused" };
    throw err;
  }
  const lines = it.given.map((g) => g.passage);
  const kept: (NotedTask & { part: string })[] = [];
  let dropped = 0;
  for (const { text, passages, words, who, when, whose } of raw.items) {
    if (!text.trim()) continue;
    // The details say who was there, and nothing to do.
    const read = reading({ found: true, points: [{ text, passages: passages.filter((n) => n !== 1) }] }, lines, 1);
    const [point] = read.status === "answered" ? inNotes(read.points, it.given) : [];
    const first = point?.from[0];
    if (!point || !first) {
      dropped += 1;
      continue;
    }
    if (kept.length === MEETING_TASKS_MAX) break;
    // It becomes a title, which has no full stop.
    const line = point.text.replace(/\.$/, "");
    if (kept.some((x) => flat(x.text) === flat(line) && x.from[0]!.note === first.note && x.from[0]!.index === first.index)) continue;
    const its = point.from;
    kept.push({
      text: line,
      from: its,
      unsure: point.unsure,
      words: first.text.trim(),
      part: says(first.text, words) ? words.trim() : first.text.trim(),
      // Who and when hold only as the notes have them.
      who: who && (says(input.details, who) || its.some((l) => says(l.by, who) || says(l.text, who))) ? who.trim() : null,
      when: when && its.some((l) => says(l.text, when)) ? when.trim() : null,
      whose,
    });
  }
  // A line that holds one thing to do is what its task is made from, the same each time it's asked. One that holds more
  // gives each its own part, or the second would be taken for the first.
  const items = kept.map(({ part, ...item }) => {
    const shares = kept.filter((x) => x.from[0]!.note === item.from[0]!.note && x.from[0]!.index === item.from[0]!.index).length > 1;
    return shares ? { ...item, words: part } : item;
  });
  return { status: "found", items, dropped, ...isFull([raw.items], MEETING_TASKS_MAX) };
}
