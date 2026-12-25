"use server";

import type { MessageRow } from "@spector/core/messages";
import { randomUUID } from "node:crypto";
import { call, tryAsViewer } from "@/server/sql";
import type { LaterState } from "./later";
import { composerData, type ComposerData } from "./panels";
import { followedThreads, repliesBefore, threadPage, type FollowedThreads, type RepliesPage, type ThreadPage } from "./threads";
import { asLoaded, asResult, compose, GONE, isId, readRow, wrongWith, type Result } from "./write";

/*
 * Threads, what's kept for later and what's been looked at: the reads a screen makes after it opened, and the writes.
 * Replying is postMessage's (actions.ts).
 */

const NO_THREAD = "Couldn't open the thread.";

/** A thread, back to one of its replies when that's an old one. */
export async function openThread(rootId: string, through: string | null = null): Promise<Result<ThreadPage>> {
  return asLoaded(() => threadPage(rootId, through), NO_THREAD);
}

export async function earlierReplies(rootId: string, before: string): Promise<Result<RepliesPage>> {
  return asLoaded(async () => (isId(rootId) && isId(before) ? repliesBefore(rootId, before) : null), "Couldn't load earlier replies.");
}

export async function moreThreads(before: string): Promise<Result<FollowedThreads>> {
  return asLoaded(async () => (Number.isNaN(Date.parse(before)) ? null : followedThreads(before)), "Couldn't load more threads.");
}

/** Whom and what a composer offers, for one opened outside its conversation. */
export async function composerFor(channelId: string): Promise<Result<ComposerData>> {
  return asLoaded(async () => (isId(channelId) ? composerData(channelId) : null), NO_THREAD);
}

/** Marks a thread read up to a reply; it never goes back. */
export async function readThread(replyId: string): Promise<void> {
  if (isId(replyId)) await tryAsViewer((q) => q.query("select public.thread_mark_read($1)", [replyId]));
}

/** Turns a thread's notifications on or off, from any message of it. */
export async function followThread(messageId: string, following: boolean): Promise<Result<null>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await q.query("select public.thread_set_following($1, $2)", [messageId, following === true]);
    return null;
  });
}

/** Makes a message, and what came after it, unread again: in its thread, or in its conversation. */
export async function markUnread(messageId: string, inThread: boolean): Promise<Result<null>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await q.query("select public.message_mark_unread($1, $2)", [messageId, inThread === true]);
    return null;
  });
}

/** Keeps a message for later, moves it between In progress, Archived and Completed, or (null) lets it go. */
export async function saveForLater(messageId: string, state: LaterState | null): Promise<Result<MessageRow>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await q.query("select public.message_save($1, $2)", [messageId, state]);
    return readRow(q, messageId);
  });
}

/** Reminds the caller of a message at a time, keeping it for later; no time takes the reminder off. */
export async function remindMe(messageId: string, at: string | null): Promise<Result<MessageRow>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  if (at !== null && Number.isNaN(Date.parse(at))) return { ok: false, error: "Pick a time for the reminder." };
  return asResult(async (q) => {
    await q.query("select public.message_remind($1, $2)", [messageId, at && new Date(at).toISOString()]);
    return readRow(q, messageId);
  });
}

/** Writes the caller a note, in their conversation with themselves, and reminds them of it at a time. */
export async function remindOfNote(text: string, at: string): Promise<Result<null>> {
  const note = { text, mentions: [] };
  const wrong = wrongWith(note) ?? (Number.isNaN(Date.parse(at)) ? "Pick a time for the reminder." : null);
  if (wrong) return { ok: false, error: wrong };
  return asResult(async (q, viewer) => {
    const mine = await call<string>(q, "public.channel_open_dm($1, '{}'::uuid[])", [viewer.firm.id]);
    const { body, bodyText } = await compose(q, viewer.firm.id, note);
    const id = await call<string>(q, "(public.message_post($1, $2::jsonb, $3, $4)).id", [mine, JSON.stringify(body), bodyText, randomUUID()]);
    await q.query("select public.message_remind($1, $2)", [id, new Date(at).toISOString()]);
    return null;
  });
}

/** Activity has been looked at: what's there isn't news anymore. */
export async function seeActivity(): Promise<void> {
  await tryAsViewer((q, viewer) => q.query("select public.message_see_activity($1)", [viewer.firm.id]));
}
