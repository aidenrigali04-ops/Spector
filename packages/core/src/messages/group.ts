import { sameRun } from "./lines";
import { dayKey, dividerLabel } from "./time";
import type { MessageRow } from "./types";

/** One person's messages within this long sit under one name. */
export const GROUP_WINDOW_MS = 5 * 60_000;

export interface Day {
  key: string;
  label: string;
  /** With `run`, the message is the first of several lines that are drawn as one. */
  messages: { message: MessageRow; startsGroup: boolean; run?: MessageRow[] }[];
}

/**
 * The list as drawn: messages by day in the firm's time zone, under each day's label, and each marked when it starts
 * a group (the day's first, a new author, more than five minutes since the last, after a system line, or on either
 * side of a reply that is in its thread and in the conversation: a line above it says so). People who joined, or left,
 * one after the other are one line.
 */
export function groupMessages(rows: readonly MessageRow[], { timeZone, now }: { timeZone: string; now: Date }): Day[] {
  const days: Day[] = [];
  let prev: MessageRow | null = null;
  for (const m of rows) {
    const key = `day-${dayKey(m.createdAt, timeZone)}`;
    let day = days.at(-1);
    if (day?.key !== key) {
      day = { key, label: dividerLabel(m.createdAt, now, timeZone), messages: [] };
      days.push(day);
      prev = null;
    }
    if (prev && sameRun(prev, m)) {
      const line = day.messages.at(-1)!;
      (line.run ??= [line.message]).push(m);
      prev = m;
      continue;
    }
    const continues =
      prev !== null &&
      m.kind === "message" &&
      prev.kind === "message" &&
      !m.alsoInChannel &&
      !prev.alsoInChannel &&
      prev.authorKind === m.authorKind &&
      prev.authorId === m.authorId &&
      Date.parse(m.createdAt) - Date.parse(prev.createdAt) <= GROUP_WINDOW_MS;
    day.messages.push({ message: m, startsGroup: !continues });
    prev = m;
  }
  return days;
}
