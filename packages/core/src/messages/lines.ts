import type { MessageRow } from "./types";

/** What a channel says about itself, as it's drawn: who, then what they did. */
export interface ChannelLine {
  /** Null when the text names them itself. */
  who: string | null;
  text: string;
  /** Everyone it's about, when the line names only some of them. */
  everyone?: string[];
}

/** What a line is made from. */
export type LineRow = Pick<MessageRow, "kind" | "authorId" | "authorKind" | "body" | "bodyText">;

/** How many a line names before it counts the rest. */
const NAMED = 3;

const comesOrGoes = (m: LineRow) => m.kind === "joined" || m.kind === "left";

/** Whether a line goes on from the one before it: people who joined, or left, one after the other. */
export const sameRun = (before: LineRow, m: LineRow): boolean => comesOrGoes(m) && before.kind === m.kind;

/**
 * A channel's own line, or a run of them as one: "Priya Shah joined", "You were added by Sam Ortiz",
 * "Priya Shah, Sam Ortiz and 2 others joined". Whoever added or removed them is in the body, so names are today's.
 */
export function channelLine(rows: readonly LineRow[], names: ReadonlyMap<string, string>, me: string): ChannelLine {
  const m = rows[0]!;
  // Topic lines from before Slice 4 have who set it in their text, and Spector as their author.
  if (m.authorKind === "system") return { who: m.kind === "topic" ? null : "Spector", text: m.bodyText };
  const name = (id: string | null) => (id === me ? "You" : ((id && names.get(id)) ?? "A former member"));
  if (!comesOrGoes(m)) return { who: name(m.authorId), text: m.bodyText };

  const ids = [...new Set(rows.map((r) => r.authorId))];
  const all = [...ids.filter((id) => id === me), ...ids.filter((id) => id !== me)].map(name);
  const shown = all.length > NAMED ? [...all.slice(0, NAMED - 1), `${all.length - NAMED + 1} others`] : all;
  const by = m.body.by;
  const oneDidIt = by && rows.every((r) => r.body.by === by) ? (by === me ? "you" : (names.get(by) ?? "a former member")) : null;
  const did = m.kind === "joined" ? "added" : "removed";
  return {
    who: shown.length < 2 ? shown[0]! : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`,
    text: oneDidIt ? `${all.length > 1 || all[0] === "You" ? "were" : "was"} ${did} by ${oneDidIt}` : m.kind,
    ...(shown.length < all.length ? { everyone: all } : {}),
  };
}
