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

/** Keeps a message, in place of what was kept of it before. */
export function keepUnsent(userId: string, unsent: Unsent, store: Store | null = browserStore()): void {
  const { channelId, clientMsgId } = unsent.row;
  const others = readUnsent(userId, channelId, store).filter((u) => u.row.clientMsgId !== clientMsgId);
  write(userId, channelId, [...others, unsent], store);
}

/** Lets a message go: the server has it, or its author deleted it. */
export function dropUnsent(userId: string, channelId: string, clientMsgId: string | null, store: Store | null = browserStore()): void {
  write(userId, channelId, readUnsent(userId, channelId, store).filter((u) => u.row.clientMsgId !== clientMsgId), store);
}
