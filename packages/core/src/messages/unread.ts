import type { MessageRow } from "./types";

/**
 * Where the New line goes: the id of the first message after the read marker that someone else wrote and that
 * isn't deleted. Null when nothing is unread. With no read marker, everything someone else wrote is unread.
 */
export function newLinePosition(rows: readonly MessageRow[], lastReadId: string | null, me: string): string | null {
  let start = 0;
  if (lastReadId) {
    const i = rows.findIndex((r) => r.id === lastReadId);
    // The marker is older than what's loaded: the New line is above the loaded page, if anywhere.
    if (i === -1) return null;
    start = i + 1;
  }
  for (let i = start; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.kind === "message" && r.authorId !== me && !r.deletedAt) return r.id;
  }
  return null;
}

/** How many messages after the read marker count as unread: never the viewer's own, never a deleted one. */
export function unreadCount(rows: readonly MessageRow[], lastReadId: string | null, me: string): number {
  const first = newLinePosition(rows, lastReadId, me);
  if (!first) return 0;
  const i = rows.findIndex((r) => r.id === first);
  return rows.slice(i).filter((r) => r.kind === "message" && r.authorId !== me && !r.deletedAt).length;
}
