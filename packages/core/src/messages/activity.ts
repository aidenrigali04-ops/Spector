import { peopleLine } from "./threads";
import type { MessageRow } from "./types";

export type ActivityKind = "mention" | "thread" | "reaction" | "reminder" | "added";

/** Something in Activity: a message, and what happened with it that's the viewer's to know. Someone added to a channel has its line about that. */
export interface ActivityItem {
  kind: ActivityKind;
  /** When it happened: the message, the newest reply or reaction, or the time a reminder was for. */
  at: string;
  /** Since they last looked at Activity, and not read where it was said. */
  unread: boolean;
  message: MessageRow;
  /** The conversation as the viewer sees it: "#bellhaven", or the other people in it. */
  where: string;
  /** Who did it, the latest first: the writer, or those who reacted. Nobody for a reminder. */
  who: string[];
  /** For reactions: the emoji, the latest first. */
  emoji?: string[];
}

export const activityKey = (i: ActivityItem): string => `${i.kind}:${i.message.id}`;

/** Newest first, each thing once: a reply that mentions you is a mention, not also a reply in a thread you follow. */
export function mergeActivity(items: readonly ActivityItem[]): ActivityItem[] {
  const mentions = new Set(items.filter((i) => i.kind === "mention").map((i) => i.message.id));
  return items
    .filter((i) => i.kind !== "thread" || !mentions.has(i.message.id))
    .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at) || activityKey(a).localeCompare(activityKey(b)));
}

/** What happened, in a line: "Priya Natarajan mentioned you in #bellhaven", "Sam and Priya reacted 👍 to your message in #bellhaven", "Sam Reyes added you to #vendor-nda". */
export function activityLine({ kind, where, who, emoji, message }: ActivityItem, names: ReadonlyMap<string, string>, me: string): string {
  const place = where.startsWith("#") ? `in ${where}` : "in a direct message";
  const name = (id: string | null) => (id && names.get(id)) || "a former member";
  if (kind === "reminder") return `Reminder: ${message.authorId === me ? "your" : `${name(message.authorId)}’s`} message ${place}`;
  const people = who.length > 1 ? peopleLine(who, names, me) : name(who[0] ?? null);
  const lead = people.charAt(0).toUpperCase() + people.slice(1);
  if (kind === "added") return `${lead} added you to ${where}`;
  if (kind === "mention") return `${lead} mentioned you ${place}`;
  if (kind === "thread") return `${lead} replied to a thread ${place}`;
  return `${lead} reacted ${(emoji ?? []).join(" ")} to your message ${place}`;
}
