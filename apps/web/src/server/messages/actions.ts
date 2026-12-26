"use server";

import { isKnownEmoji, MESSAGE_LIMIT, recordLink, type MessageRow, type Typed } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { cookies } from "next/headers";
import { after } from "next/server";
import { messageFileStore } from "@/lib/message-file-storage";
import { call, pgCode, row, rows, tryAsMember, tryAsViewer } from "@/server/sql";
import { LAST_CHANNEL_COOKIE } from "./channel";
import { messagesBefore, type HistoryPage } from "./history";
import { filesForYou, filesIn, pinnedIn, placeNames, type FilesPage, type PinnedPage, type SharedFile } from "./panels";
import { asLoaded, asResult, CLOSED, compose, GONE, isId, passing, picksOf, postOnce, readRow, refusal, wrongWith, type ReplyTo, type Result, type Sent } from "./write";

/*
 * Messages' writes, over the database's functions, which run as the caller and refuse what they may not do:
 * message_post (idempotent on client_msg_id), message_edit, message_delete, channel_mark_read and the composer's.
 * Threads', people's and tasks' are in their own files beside this one.
 *
 * The browser sends what was typed (Typed), never a finished message: the server makes the body, its plain text and
 * its mentions from it, so they can't disagree.
 */

export type { Result } from "./write";

/** Stores a message. The browser's sends come through /api/messages/post. */
export async function postMessage(channelId: string, typed: Typed, clientMsgId: string, fileIds: string[] = [], reply: ReplyTo | null = null): Promise<Sent> {
  const wrong = wrongWith(typed, fileIds.length > 0);
  if (wrong) return { ok: false, error: wrong };
  const waits = await notReady(fileIds);
  if (waits) return waits;
  if (!isId(channelId) || !isId(clientMsgId) || (reply && !isId(reply.to))) return { ok: false, error: CLOSED };
  return postOnce(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
    const message = [JSON.stringify(body), bodyText, clientMsgId];
    const id = reply
      ? await call<string>(q, "(public.message_reply($1, $2::jsonb, $3, $4, $5::uuid[], $6)).id", [reply.to, ...message, fileIds, reply.alsoInChannel === true])
      : fileIds.length
        ? await call<string>(q, "(public.message_post_files($1, $2::jsonb, $3, $4, $5::uuid[])).id", [channelId, ...message, fileIds])
        : await call<string>(q, "(public.message_post($1, $2::jsonb, $3, $4)).id", [channelId, ...message]);
    const stored = await readRow(q, id);
    await dropDraft(q, viewer.id, channelId, typed, stored.threadParentId);
    return stored;
  });
}

/** A draft goes with its message. The composer clears it too, but that word can be lost, and it would be sent twice. */
async function dropDraft(q: Queryable, userId: string, channelId: string, typed: Typed, thread: string | null = null): Promise<void> {
  await q.query(
    `select public.message_save_draft(d.channel_id, '', '[]', d.thread_parent_id) from public.message_drafts d
     where d.channel_id = $1 and d.user_id = $2 and d.text = $3 and d.thread_parent_id is not distinct from $4::uuid`,
    [channelId, userId, typed.text, thread],
  );
}

/** Why these files can't be sent, now or at all, or null: each is the sender's own, and what was uploaded is what was declared. */
async function notReady(fileIds: string[]): Promise<Exclude<Sent, { ok: true }> | null> {
  if (!fileIds.length) return null;
  const no = (error: string) => ({ ok: false, error }) as const;
  const store = messageFileStore();
  if (!store || fileIds.length > 10 || fileIds.some((f) => !isId(f))) return no("A file isn't ready to send.");
  const r = await tryAsViewer((q) =>
    rows<{ path: string; mime: string; size: number }>(q, "select f.storage_path as path, f.mime, f.size::int as size from public.message_files f where f.id = any($1::uuid[])", [fileIds]),
  );
  if (r.error && passing(r.error.code)) return { ...no(refusal(r.error)), later: true };
  if (r.error || r.data.length !== new Set(fileIds).size) return no("A file isn't ready to send.");
  try {
    const whole = await Promise.all(
      r.data.map(async (f) => {
        const got = await store.arrived(f.path);
        return got !== null && (got.size ?? f.size) === f.size && (got.mime ?? f.mime) === f.mime;
      }),
    );
    return whole.every(Boolean) ? null : no("A file didn't finish uploading. Take it off and attach it again.");
  } catch {
    return { ...no("Files can't be checked just now. Try again."), later: true };
  }
}

export async function editMessage(messageId: string, typed: Typed): Promise<Result<MessageRow>> {
  const wrong = isId(messageId) ? wrongWith(typed) : GONE;
  if (wrong) return { ok: false, error: wrong };
  return asResult(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
    await q.query("select public.message_edit($1, $2::jsonb, $3)", [messageId, JSON.stringify(body), bodyText]);
    return readRow(q, messageId);
  });
}

export async function deleteMessage(messageId: string): Promise<Result<null>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await q.query("select public.message_delete($1)", [messageId]);
    return null;
  });
}

/** Moves the read marker forward to a message; it never moves back. */
export async function markRead(channelId: string, messageId: string): Promise<Result<null>> {
  if (!isId(channelId) || !isId(messageId)) return { ok: true, data: null };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.channel_mark_read($1, $2)", [channelId, messageId]);
    return null;
  });
  if (r.error && pgCode(r.error) !== "42501") return { ok: false, error: refusal(r.error) };
  return { ok: true, data: null };
}

export async function olderMessages(channelId: string, beforeId: string): Promise<Result<HistoryPage>> {
  return asLoaded(async () => (isId(channelId) && isId(beforeId) ? messagesBefore(channelId, beforeId) : null), "Couldn't load older messages.");
}

/** Remembers the channel open last, so /messages lands there. */
export async function rememberChannel(channelId: string): Promise<void> {
  if (!isId(channelId)) return;
  (await cookies()).set(LAST_CHANNEL_COOKIE, channelId, { path: "/", sameSite: "lax", httpOnly: true, maxAge: 60 * 60 * 24 * 365 });
}

/** Marks the caller as typing in a conversation, or clears it. Refusals are dropped: typing is a courtesy. */
export async function setTyping(channelId: string, typing: boolean): Promise<void> {
  if (!isId(channelId)) return;
  await tryAsViewer((q) => q.query("select public.channel_set_typing($1, $2)", [channelId, typing]));
}

/** Reports whether the caller's tab is in use, for colleagues' presence dots. */
export async function reportPresence(state: "active" | "away"): Promise<void> {
  if (state !== "active" && state !== "away") return;
  await tryAsViewer((q, viewer) => q.query("select public.member_report_presence($1, $2)", [viewer.firm.id, state]));
}

/** Adds or removes the caller's reaction. Only Spector's standard emoji. */
export async function react(messageId: string, emoji: string, on: boolean): Promise<Result<MessageRow>> {
  if (!isId(messageId) || !isKnownEmoji(emoji)) return { ok: false, error: "That reaction can't be added." };
  return asResult(async (q) => {
    await q.query("select public.message_react($1, $2, $3)", [messageId, emoji, on]);
    return readRow(q, messageId);
  });
}

export async function pin(messageId: string, pinned: boolean): Promise<Result<MessageRow>> {
  if (!isId(messageId)) return { ok: false, error: GONE };
  return asResult(async (q) => {
    await q.query("select public.message_pin($1, $2)", [messageId, pinned]);
    return readRow(q, messageId);
  });
}

export async function setTopic(channelId: string, topic: string): Promise<Result<null>> {
  if (!isId(channelId)) return { ok: false, error: CLOSED };
  if (topic.trim().length > 250) return { ok: false, error: "A topic can be up to 250 characters." };
  return asResult(async (q) => {
    await q.query("select public.channel_set_topic($1, $2)", [channelId, topic]);
    return null;
  });
}

/** Keeps what the caller typed in a conversation or a thread, for when they come back; empty forgets it. */
export async function saveDraft(channelId: string, typed: Typed, thread: string | null = null): Promise<void> {
  if (!isId(channelId) || (thread !== null && !isId(thread))) return;
  if (typeof typed?.text !== "string" || typed.text.length > MESSAGE_LIMIT || !Array.isArray(typed.mentions)) return;
  await tryAsViewer((q) => q.query("select public.message_save_draft($1, $2, $3::jsonb, $4)", [channelId, typed.text, JSON.stringify(picksOf(typed.mentions)), thread]));
}

export interface Scheduled {
  id: string;
  channelId: string;
  bodyText: string;
  sendAt: string;
}

export async function scheduleMessage(channelId: string, typed: Typed, sendAt: string): Promise<Result<Scheduled>> {
  if (!isId(channelId) || Number.isNaN(Date.parse(sendAt))) return { ok: false, error: "Pick a time to send it." };
  const wrong = wrongWith(typed);
  if (wrong) return { ok: false, error: wrong };
  const r = await tryAsViewer(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
    await dropDraft(q, viewer.id, channelId, typed);
    return row<Scheduled>(
      q,
      `select s.id, s.channel_id as "channelId", s.body_text as "bodyText", s.send_at as "sendAt"
       from public.message_schedule($1, $2::jsonb, $3, $4::timestamptz) s`,
      [channelId, JSON.stringify(body), bodyText, new Date(sendAt).toISOString()],
    );
  });
  return r.error || !r.data ? { ok: false, error: r.error ? refusal(r.error) : "That didn't go through. Try again." } : { ok: true, data: r.data };
}

export async function unscheduleMessage(id: string): Promise<Result<null>> {
  if (!isId(id)) return { ok: false, error: "That message was already sent or canceled." };
  return asResult(async (q) => {
    await q.query("select public.message_unschedule($1)", [id]);
    return null;
  });
}

/** What the conversations are called that a message kept in the browser wasn't sent in. One closed to its author since is left out. */
export async function placesOf(channelIds: string[]): Promise<Result<Record<string, string>>> {
  return asLoaded(() => placeNames(channelIds.filter(isId).slice(0, 100)), "Couldn't load.");
}

export interface UploadSlot {
  id: string;
  /** The type it was declared as, which the upload has to say too. */
  mime: string;
  uploadUrl: string;
}

const MAX_FILE = 50 * 1024 * 1024;

/** Starts uploads to a conversation: a row per file (the database checks access and size) and a signed upload URL. */
export async function startUploads(
  channelId: string,
  files: { name: string; mime: string; size: number; width: number | null; height: number | null }[],
): Promise<Result<UploadSlot[]>> {
  if (!isId(channelId) || files.length === 0 || files.length > 10) return { ok: false, error: "Attach from one to ten files." };
  if (files.some((f) => f.size > MAX_FILE)) return { ok: false, error: "Files can be up to 50 MB." };
  const store = messageFileStore();
  if (!store) return { ok: false, error: "Files can't be attached on this server yet." };
  const r = await tryAsViewer(async (q, viewer) => {
    const started: { id: string; path: string; mime: string }[] = [];
    for (const f of files) {
      const mime = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(f.mime) ? f.mime.toLowerCase() : "application/octet-stream";
      const dim = (n: number | null) => (n && Number.isInteger(n) && n > 0 && n <= 20000 ? n : null);
      const slot = await row<{ id: string; path: string }>(
        q,
        "select f.id, f.storage_path as path from public.message_file_start($1, $2, $3, $4, $5, $6) f",
        [channelId, f.name.slice(0, 255) || "file", mime, Math.max(1, Math.floor(f.size)), dim(f.width), dim(f.height)],
      );
      if (!slot) throw new Error("no row");
      started.push({ ...slot, mime });
    }
    return { started, me: viewer.id };
  });
  if (r.error) return { ok: false, error: refusal(r.error) };
  // What they left behind a week ago goes once they have their answer.
  after(() => takeBack(r.data.me, []));
  try {
    // After the transaction: Storage answering slowly mustn't hold the database's few connections.
    return { ok: true, data: await Promise.all(r.data.started.map(async ({ id, mime, path }) => ({ id, mime, uploadUrl: await store.signUpload(path) }))) };
  } catch {
    return { ok: false, error: "The file wasn't attached. Try again." };
  }
}

/** Takes back files the caller attached and didn't send. */
export async function discardUploads(fileIds: string[]): Promise<void> {
  if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 10 || fileIds.some((f) => !isId(f))) return;
  const r = await tryAsViewer(async (_, viewer) => viewer.id);
  if (r.data) await takeBack(r.data, fileIds);
}

/** Removes a person's unsent files, and any a week old: row and stored file together, or neither. */
async function takeBack(userId: string, fileIds: string[]): Promise<void> {
  const store = messageFileStore();
  if (!store) return;
  await tryAsMember(userId, async (q) => {
    const gone = await rows<{ path: string }>(q, "select path from public.message_files_discard($1::uuid[]) as path", [fileIds]);
    if (gone.length) await store.remove(gone.map((f) => f.path));
  });
}

export interface RecordPreview {
  href: string;
  kind: "client" | "matter";
  title: string;
  detail: string | null;
}

/**
 * Previews for links to Spector records, read as the viewer: a client or matter they may not open (a wall, another
 * firm, deleted) gives nothing, so its name never reaches them.
 */
export async function recordPreviews(hrefs: string[]): Promise<RecordPreview[]> {
  const wanted = [...new Set(hrefs)].slice(0, 20).map(recordLink).filter((x): x is { href: string; kind: "client" | "matter"; id: string } => Boolean(x));
  if (!wanted.length) return [];
  const r = await tryAsViewer(async (q, viewer) => {
    const out: RecordPreview[] = [];
    const clients = wanted.filter((w) => w.kind === "client").map((w) => w.id);
    const matters = wanted.filter((w) => w.kind === "matter").map((w) => w.id);
    const cs = clients.length
      ? await q.query<{ id: string; title: string; detail: string | null }>(
          "select c.id, c.name as title, null::text as detail from public.clients c where c.id = any($1::uuid[]) and c.workspace_id = $2 and c.deleted_at is null",
          [clients, viewer.firm.id],
        )
      : { rows: [] };
    const ms = matters.length
      ? await q.query<{ id: string; title: string; detail: string | null }>(
          "select m.id, m.name as title, m.number as detail from public.matters m where m.id = any($1::uuid[]) and m.workspace_id = $2 and m.deleted_at is null",
          [matters, viewer.firm.id],
        )
      : { rows: [] };
    for (const w of wanted) {
      const hit = (w.kind === "client" ? cs.rows : ms.rows).find((x) => x.id === w.id);
      if (hit) out.push({ href: w.href, kind: w.kind, title: hit.title, detail: hit.detail });
    }
    return out;
  });
  return r.error ? [] : r.data;
}

export async function channelPins(channelId: string): Promise<Result<PinnedPage>> {
  return asLoaded(async () => (isId(channelId) ? pinnedIn(channelId) : null), "Couldn't load the pins.");
}

export async function channelFiles(channelId: string): Promise<Result<SharedFile[]>> {
  return asLoaded(async () => (isId(channelId) ? filesIn(channelId) : null), "Couldn't load the files.");
}

/** The next page of the files in your conversations, after one of them. */
export async function moreFiles(after: { at: string; id: string }): Promise<Result<FilesPage>> {
  return asLoaded(async () => (isId(after?.id) && !Number.isNaN(Date.parse(after.at)) ? filesForYou({ at: after.at, id: after.id }) : null), "Couldn't load more files.");
}
