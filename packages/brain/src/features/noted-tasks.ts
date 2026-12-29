import { MEETING_TASKS_MAX, TASK_WORDS_MAX, type NoteLink, type NotedTask } from "@spector/core/meetings";
import { z } from "zod";
import { inNotes, type Given } from "./meetings/read";
import { isFull, reading } from "./reading";
import { flat, says } from "./words";

/**
 * What typed notes leave to be done, as it's kept from what a model said of them: a meeting's notes, or a call's as it's
 * logged. The model says what, who, the words for when and whose promise it is, and what holds up of that is decided here.
 */
export const RawNotedTask = z.object({ text: z.string(), passages: z.array(z.number()), words: z.string(), who: z.string().nullable(), when: z.string().nullable(), whose: z.enum(["firm", "client"]) });
export type RawNotedTask = z.infer<typeof RawNotedTask>;

/** As much of a long line as a task is made from. */
const cut = (s: string) => (s.length > TASK_WORDS_MAX ? s.slice(0, TASK_WORDS_MAX).replace(/\s+\S*$/, "") : s);

/** The tasks that rest on a line of the notes. `given` has their details first, as passage 1. */
export function notedTasks(raw: readonly RawNotedTask[], given: readonly Given[], details: string): { items: NotedTask[]; dropped: number; full?: true } {
  const lines = given.map((g) => g.passage);
  /** A line as it stands: without what's crossed out in it. */
  const stands = (l: NoteLink) => given.find((g) => g.note?.id === l.note && g.line?.index === l.index)?.passage.text ?? l.text;
  /** `part`: this task's own words in its line, when they're there. */
  const kept: (NotedTask & { part: string | null })[] = [];
  let dropped = 0;
  for (const { text, passages, words, who, when, whose } of raw) {
    if (!text.trim()) continue;
    // The details say who was there, and nothing to do.
    const read = reading({ found: true, points: [{ text, passages: passages.filter((n) => n !== 1) }] }, lines, 1);
    const [point] = read.status === "answered" ? inNotes(read.points, given) : [];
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
      words: stands(first).trim(),
      part: says(stands(first), words) ? words.trim() : null,
      // Who and when hold only as the notes have them.
      who: who && (says(details, who) || its.some((l) => says(l.by, who) || says(stands(l), who))) ? who.trim() : null,
      when: when && its.some((l) => says(stands(l), when)) ? when.trim() : null,
      whose,
    });
  }
  // A line that holds one thing to do is what its task is made from, the same each time it's asked. One that holds more,
  // or is longer than a task is made from, gives each its own part of it.
  const sameLine = (a: NotedTask, b: NotedTask) => a.from[0]!.note === b.from[0]!.note && a.from[0]!.index === b.from[0]!.index;
  const own = kept.map((item) => {
    const shares = kept.some((x) => x !== item && sameLine(x, item));
    return cut(((shares || item.words.length > TASK_WORDS_MAX) && item.part) || item.words);
  });
  // Two with the same words would be one task: each of those goes by what it is instead.
  const items = kept.map(({ part: _, ...item }, i) => ({ ...item, words: kept.some((x, k) => k !== i && sameLine(x, item) && flat(own[k]!) === flat(own[i]!)) ? item.text : own[i]! }));
  return { items, dropped, ...isFull([raw], MEETING_TASKS_MAX) };
}
