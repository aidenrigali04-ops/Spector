import type { MessageRow } from "./types";

export type ActivityKind = "mention" | "thread" | "reaction" | "reminder";

/** Something in Activity: a message, and what happened with it that's the viewer's to know. */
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
