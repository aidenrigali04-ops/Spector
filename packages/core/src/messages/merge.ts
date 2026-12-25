import type { MessageRow } from "./types";

/** Which version of a message a row is. */
const stamp = (r: MessageRow) => Date.parse(r.changedAt ?? "") || Math.max(Date.parse(r.deletedAt ?? "") || 0, Date.parse(r.editedAt ?? "") || 0);

/** Order by when it was sent, then by id, as the database does. */
export function compareMessages(a: MessageRow, b: MessageRow): number {
  const t = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (t !== 0) return t;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Merges what's held with what arrived (a fetched page, the sender's own optimistic row, a live insert or update)
 * so every message shows once and in order. Rows are the same message when they share an id, or an author and a
 * `clientMsgId` (an optimistic row and the stored one). The stored row replaces the optimistic one; a later version
 * (an edit, a delete, a reaction) replaces an earlier one, never the other way round.
 */
export function mergeMessages(held: readonly MessageRow[], incoming: readonly MessageRow[]): MessageRow[] {
  const byId = new Map<string, MessageRow>();
  const byClient = new Map<string, string>();
  const clientKey = (r: MessageRow) => (r.clientMsgId ? `${r.authorId}:${r.clientMsgId}` : null);

  const put = (r: MessageRow) => {
    const ck = clientKey(r);
    const sameId = ck ? byClient.get(ck) : undefined;
    const existingId = byId.has(r.id) ? r.id : sameId;
    if (existingId) {
      const existing = byId.get(existingId)!;
      // A row still sending never replaces the stored one, and an older version never replaces a newer one.
      if (r.pending && !existing.pending) return;
      if (!existing.pending && stamp(r) < stamp(existing)) return;
      if (existingId !== r.id) byId.delete(existingId);
    }
    byId.set(r.id, r);
    if (ck) byClient.set(ck, r.id);
  };
  for (const r of held) put(r);
  for (const r of incoming) put(r);
  return [...byId.values()].sort(compareMessages);
}
