import { changedAgo } from "../crm/changed";
import type { MessageRow } from "./types";

/** Whether a conversation shows a message itself: it isn't a reply, or it's one that was sent there too. */
export const inConversation = (m: MessageRow): boolean => !m.threadParentId || Boolean(m.alsoInChannel);

/** Whether a message is a thread's first message or one of its replies. */
export const inThread = (m: MessageRow, rootId: string): boolean => m.id === rootId || m.threadParentId === rootId;

/** A thread, by its conversation: "Thread in #bellhaven", "Thread with Sam Reyes", "Thread with yourself". */
export const threadIn = (where: string): string => (where.startsWith("#") ? `Thread in ${where}` : `Thread with ${/^You$| \(you\)$/.test(where) ? "yourself" : where}`);

/** "1 reply", "3 replies". */
export const repliesLabel = (n: number): string => `${n} ${n === 1 ? "reply" : "replies"}`;

/** "Last reply 5 minutes ago", "Last reply yesterday", "Last reply on Dec 4". */
export const lastReplyLabel = (at: string, now: Date, timeZone: string): string => `Last reply ${changedAgo(new Date(at), now, timeZone)}`;

/**
 * Where a thread's New line goes: its first reply after `readAt` that stands. Writing one reads the thread, so one of your
 * own is only there when you marked it unread.
 */
export function firstUnreadReply(replies: readonly MessageRow[], readAt: string | null): string | null {
  if (!readAt) return null;
  return replies.find((r) => !r.pending && !r.deletedAt && isAfter(r.createdAt, readAt))?.id ?? null;
}

/**
 * Whether one of the database's times is after another. They carry microseconds, which `Date` drops: a reply and the
 * marker at it are the same instant only when every digit agrees.
 */
export function isAfter(a: string, b: string): boolean {
  const [x, y] = [Date.parse(a), Date.parse(b)];
  return x === y ? micros(a) > micros(b) : x > y;
}

const micros = (at: string): number => Number((/\.(\d+)/.exec(at)?.[1] ?? "").padEnd(6, "0").slice(0, 6));

/** "You", "You and Sam", "You, Priya and Sam", "You, Priya, Sam and 2 others": who is in a thread, by first name. */
export function peopleLine(ids: readonly string[], names: ReadonlyMap<string, string>, me: string): string {
  const others = [...new Set(ids)].filter((id) => id !== me).map((id) => names.get(id)?.split(" ")[0] ?? "a former member");
  const all = ids.includes(me) ? ["You", ...others] : others;
  const shown = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} others`] : all;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}
