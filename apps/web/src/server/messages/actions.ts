"use server";

import { isValidBody, MESSAGE_LIMIT, MESSAGE_TOO_LONG, type MessageBody, type MessageRow } from "@spector/core/messages";
import { cookies } from "next/headers";
import { call, pgCode, tryAsViewer } from "@/server/sql";
import { LAST_CHANNEL_COOKIE } from "./channel";
import { messagesAfter, messagesBefore, type HistoryPage } from "./history";

/*
 * Messages' writes, over the database's functions, which run as the caller and refuse what they may not do:
 * message_post (idempotent on client_msg_id), message_edit, message_delete and channel_mark_read.
 */

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ROW = `json_build_object('id', m.id, 'channelId', m.channel_id, 'authorId', m.author_id, 'authorKind', m.author_kind,
  'kind', m.kind, 'body', m.body, 'bodyText', m.body_text, 'clientMsgId', m.client_msg_id, 'createdAt', m.created_at,
  'editedAt', m.edited_at, 'deletedAt', m.deleted_at)`;

function refusal(err: { code?: string; message: string }): string {
  if (err.code === "22001") return MESSAGE_TOO_LONG;
  if (err.code === "42501" || err.code === "22023") return err.message;
  return "That didn't go through. Try again.";
}

function checkBody(body: MessageBody, text: string): string | null {
  if (!isValidBody(body)) return "That message can't be sent.";
  if (text.length > MESSAGE_LIMIT) return MESSAGE_TOO_LONG;
  if (!text.trim()) return "A message can't be empty.";
  return null;
}

export async function postMessage(channelId: string, body: MessageBody, text: string, clientMsgId: string): Promise<Result<MessageRow>> {
  if (!UUID.test(channelId) || !UUID.test(clientMsgId)) return { ok: false, error: "That conversation isn't open to you." };
  const bad = checkBody(body, text);
  if (bad) return { ok: false, error: bad };
  const post = () =>
    tryAsViewer((q) =>
      call<MessageRow>(q, `(select ${ROW} from public.message_post($1, $2::jsonb, $3, $4) m)`, [channelId, JSON.stringify(body), text, clientMsgId]),
    );
  let r = await post();
  // The same send twice at once: neither sees the other, and the second is refused when the first is stored. Asked
  // again, message_post finds the stored message and gives it back.
  if (pgCode(r.error) === "23505") r = await post();
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

export async function editMessage(messageId: string, body: MessageBody, text: string): Promise<Result<MessageRow>> {
  if (!UUID.test(messageId)) return { ok: false, error: "That message isn't there anymore." };
  const bad = checkBody(body, text);
  if (bad) return { ok: false, error: bad };
  const r = await tryAsViewer((q) =>
    call<MessageRow>(q, `(select ${ROW} from public.message_edit($1, $2::jsonb, $3) m)`, [messageId, JSON.stringify(body), text]),
  );
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

export async function deleteMessage(messageId: string): Promise<Result<null>> {
  if (!UUID.test(messageId)) return { ok: false, error: "That message isn't there anymore." };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.message_delete($1)", [messageId]);
    return null;
  });
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: null };
}

/** Moves the read marker forward to a message; it never moves back. */
export async function markRead(channelId: string, messageId: string): Promise<Result<null>> {
  if (!UUID.test(channelId) || !UUID.test(messageId)) return { ok: true, data: null };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.channel_mark_read($1, $2)", [channelId, messageId]);
    return null;
  });
  if (r.error && pgCode(r.error) !== "42501") return { ok: false, error: refusal(r.error) };
  return { ok: true, data: null };
}

export async function olderMessages(channelId: string, beforeId: string): Promise<Result<HistoryPage>> {
  if (!UUID.test(channelId) || !UUID.test(beforeId)) return { ok: false, error: "Couldn't load older messages." };
  try {
    return { ok: true, data: await messagesBefore(channelId, beforeId) };
  } catch {
    return { ok: false, error: "Couldn't load older messages." };
  }
}

export async function newerMessages(channelId: string, afterId: string): Promise<Result<HistoryPage>> {
  if (!UUID.test(channelId) || !UUID.test(afterId)) return { ok: false, error: "Couldn't load new messages." };
  try {
    return { ok: true, data: await messagesAfter(channelId, afterId) };
  } catch {
    return { ok: false, error: "Couldn't load new messages." };
  }
}

/** Remembers the channel open last, so /messages lands there. */
export async function rememberChannel(channelId: string): Promise<void> {
  if (!UUID.test(channelId)) return;
  (await cookies()).set(LAST_CHANNEL_COOKIE, channelId, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
}

/** Marks the caller as typing in a conversation, or clears it. Refusals are dropped: typing is a courtesy. */
export async function setTyping(channelId: string, typing: boolean): Promise<void> {
  if (!UUID.test(channelId)) return;
  await tryAsViewer((q) => q.query("select public.channel_set_typing($1, $2)", [channelId, typing]));
}

/** Reports whether the caller's tab is in use, for colleagues' presence dots. */
export async function reportPresence(state: "active" | "away"): Promise<void> {
  if (state !== "active" && state !== "away") return;
  await tryAsViewer((q, viewer) => q.query("select public.member_report_presence($1, $2)", [viewer.firm.id, state]));
}
