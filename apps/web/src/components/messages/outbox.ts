import type { MessageRow } from "@spector/core/messages";

/*
 * Messages the server doesn't have yet, kept for this tab until it does. A page can go away while one waits: the
 * person reloads, or a refresh caught by a dropped connection becomes a full page load. The conversation puts what's
 * here back when it opens. One that was still sending goes out again (message_post keeps one per client_msg_id); one
 * that failed waits for Retry.
 *
 * Session storage, by person and conversation: it survives a reload, ends with the tab, and never shows one person's
 * words to the next who signs in.
 */

export interface Unsent {
  row: MessageRow;
  /** Why it wasn't sent, once it failed. */
  error?: string;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyOf = (userId: string, channelId: string) => `spector-unsent:${userId}:${channelId}`;

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    // Storage is blocked: messages still send, they just don't outlive the page.
    return null;
  }
}

const isUnsent = (u: unknown, channelId: string): u is Unsent => {
  const row = (u as Unsent | null)?.row;
  return Boolean(
    row &&
      row.channelId === channelId &&
      typeof row.clientMsgId === "string" &&
      typeof row.bodyText === "string" &&
      Array.isArray(row.body?.content) &&
      (row.pending === "sending" || row.pending === "failed"),
  );
};

export function readUnsent(userId: string, channelId: string, store: Store | null = browserStore()): Unsent[] {
  try {
    const held: unknown = JSON.parse(store?.getItem(keyOf(userId, channelId)) ?? "[]");
    return Array.isArray(held) ? held.filter((u) => isUnsent(u, channelId)) : [];
  } catch {
    return [];
  }
}

function write(userId: string, channelId: string, list: Unsent[], store: Store | null) {
  try {
    if (list.length) store?.setItem(keyOf(userId, channelId), JSON.stringify(list));
    else store?.removeItem(keyOf(userId, channelId));
  } catch {
    // Full or blocked: the message is still on screen.
  }
}

/** Keeps a message on its way out, in place of what was kept of it before. */
export function keepUnsent(userId: string, row: MessageRow, store: Store | null = browserStore()): void {
  const others = readUnsent(userId, row.channelId, store).filter((u) => u.row.clientMsgId !== row.clientMsgId);
  write(userId, row.channelId, [...others, { row }], store);
}

/**
 * Marks a kept message as failed, with why. One no longer kept stays gone: its author deleted it, its stored row
 * arrived meanwhile, or signing out emptied the tab's storage.
 */
export function failUnsent(userId: string, row: MessageRow, error: string, store: Store | null = browserStore()): void {
  const held = readUnsent(userId, row.channelId, store);
  if (!held.some((u) => u.row.clientMsgId === row.clientMsgId)) return;
  const failed: Unsent = { row: { ...row, pending: "failed" }, error };
  write(userId, row.channelId, held.map((u) => (u.row.clientMsgId === row.clientMsgId ? failed : u)), store);
}

/** Lets a message go: the server has it, or its author deleted it. */
export function dropUnsent(userId: string, channelId: string, clientMsgId: string | null, store: Store | null = browserStore()): void {
  write(userId, channelId, readUnsent(userId, channelId, store).filter((u) => u.row.clientMsgId !== clientMsgId), store);
}

/** Lets go of every message among `rows` that the server turns out to have: its answer never came, but the row did. */
export function settleUnsent(userId: string, channelId: string, rows: readonly MessageRow[], store: Store | null = browserStore()): void {
  const held = readUnsent(userId, channelId, store);
  if (!held.length) return;
  const stored = new Set(rows.filter((r) => !r.pending && r.authorId === userId).map((r) => r.clientMsgId));
  const left = held.filter((u) => !stored.has(u.row.clientMsgId));
  if (left.length < held.length) write(userId, channelId, left, store);
}
