import type { Reaction } from "./types";

/** A message's reactions with one person's emoji put on or taken off. */
export function withReaction(held: readonly Reaction[], emoji: string, userId: string, on: boolean): Reaction[] {
  const others = held.map((r) => (r.emoji === emoji ? { ...r, users: r.users.filter((u) => u !== userId) } : r));
  if (!on) return others.filter((r) => r.users.length);
  if (!others.some((r) => r.emoji === emoji)) return [...others, { emoji, users: [userId] }];
  return others.map((r) => (r.emoji === emoji ? { ...r, users: [...r.users, userId] } : r));
}
