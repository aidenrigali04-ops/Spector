import { dayKey, dividerLabel } from "./time";
import type { MessageRow } from "./types";

/** One person's messages within this long sit under one name. */
export const GROUP_WINDOW_MS = 5 * 60_000;

export type ListItem =
  | { type: "divider"; key: string; label: string }
  | { type: "message"; key: string; message: MessageRow; startsGroup: boolean };

/**
 * The list as drawn: a date divider before each new day in the firm's time zone, and each message marked when it
 * starts a group (a new author, more than five minutes since the last, after a divider or a system line).
 */
export function groupMessages(rows: readonly MessageRow[], { timeZone, now }: { timeZone: string; now: Date }): ListItem[] {
  const items: ListItem[] = [];
  let day: string | null = null;
  let prev: MessageRow | null = null;
  for (const m of rows) {
    const d = dayKey(m.createdAt, timeZone);
    if (d !== day) {
      items.push({ type: "divider", key: `day-${d}`, label: dividerLabel(m.createdAt, now, timeZone) });
      day = d;
      prev = null;
    }
    const continues =
      prev !== null &&
      m.kind === "message" &&
      prev.kind === "message" &&
      prev.authorKind === m.authorKind &&
      prev.authorId === m.authorId &&
      Date.parse(m.createdAt) - Date.parse(prev.createdAt) <= GROUP_WINDOW_MS;
    items.push({ type: "message", key: m.id, message: m, startsGroup: !continues });
    prev = m;
  }
  return items;
}
