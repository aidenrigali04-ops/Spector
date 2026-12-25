"use server";

import {
  composeMessage,
  isKnownEmoji,
  MESSAGE_LIMIT,
  MESSAGE_TOO_LONG,
  recordLink,
  type MentionPick,
  type MessageRow,
  type Typed,
} from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { cookies } from "next/headers";
import { after } from "next/server";
import { messageFileStore } from "@/lib/message-file-storage";
import { call, pgCode, row, rows, tryAsMember, tryAsViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { LAST_CHANNEL_COOKIE } from "./channel";
import { messagesAfter, messagesBefore, type HistoryPage } from "./history";
import { filesIn, pinnedIn, type PinnedPage, type SharedFile } from "./panels";
import { composerReady, messageColumns } from "./rows";

/*
 * Messages' writes, over the database's functions, which run as the caller and refuse what they may not do:
 * message_post (idempotent on client_msg_id), message_edit, message_delete, channel_mark_read and the composer's.
 *
 * The browser sends what was typed (Typed), never a finished message: the server makes the body, its plain text and
 * its mentions from it, so they can't disagree.
 */

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MENTIONS = 50;

function refusal(err: { code?: string; message: string }): string {
  if (err.code === "22001") return MESSAGE_TOO_LONG;
  if (err.code === "42501" || err.code === "22023") return err.message;
  return "That didn't go through. Try again.";
}

/** A message as the browser holds it, read as the viewer after a write. */
async function readRow(q: Queryable, id: string): Promise<MessageRow> {
  const found = await row<MessageRow>(q, `select ${await messageColumns(q)} from public.channel_messages m where m.id = $1`, [id]);
  if (!found) throw Object.assign(new Error("That message isn't there anymore."), { code: "42501" });
  return found;
}

/** What's wrong with what was typed, or null. Beside a file, it may be empty. */
function wrongWith(typed: Typed, besideFiles = false): string | null {
  if (typeof typed?.text !== "string" || !Array.isArray(typed.mentions)) return "That message can't be sent.";
  if (typed.text.length > MESSAGE_LIMIT) return MESSAGE_TOO_LONG;
  if (!besideFiles && !typed.text.trim()) return "A message can't be empty.";
  return null;
}

/** The people picked with @, down to what a pick is. The newest are kept when there are too many. */
const picksOf = (mentions: MentionPick[]): MentionPick[] =>
  mentions
    .filter((m) => typeof m?.id === "string" && UUID.test(m.id) && typeof m.label === "string" && m.label.length > 0 && m.label.length <= 200)
    .slice(-MAX_MENTIONS)
    .map(({ id, label }) => ({ id, label }));

/** The message for what was typed. Only the firm's people are mentioned, each by the name they have now. */
async function compose(q: Queryable, firmId: string, typed: Typed) {
  const picks = picksOf(typed.mentions);
  const people = picks.length
    ? await rows<{ id: string; name: string }>(
        q,
        `select wm.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name
         from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
         where wm.workspace_id = $1 and wm.user_id = any($2::uuid[])`,
        [firmId, picks.map((p) => p.id)],
      )
    : [];
  const names = new Map(people.map((p) => [p.id, p.name]));
  return composeMessage({ text: typed.text, mentions: picks.flatMap((p) => (names.has(p.id) ? [{ ...p, name: names.get(p.id)! }] : [])) });
}

/**
 * Runs a send, and once more if the same send got there first. Two at once don't see each other, and the second is
 * refused when the first is stored; asked again, the database finds the stored message and gives it back.
 */
async function postOnce(post: (q: Queryable, viewer: Viewer) => Promise<MessageRow>): Promise<Result<MessageRow>> {
  let r = await tryAsViewer(post);
  if (pgCode(r.error) === "23505") r = await tryAsViewer(post);
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

export async function postMessage(channelId: string, typed: Typed, clientMsgId: string, fileIds: string[] = []): Promise<Result<MessageRow>> {
  if (!UUID.test(channelId) || !UUID.test(clientMsgId)) return { ok: false, error: "That conversation isn't open to you." };
  const wrong = wrongWith(typed, fileIds.length > 0) ?? (await notReady(fileIds));
  if (wrong) return { ok: false, error: wrong };
  return postOnce(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
    const message = [channelId, JSON.stringify(body), bodyText, clientMsgId];
    const id = fileIds.length
      ? await call<string>(q, "(public.message_post_files($1, $2::jsonb, $3, $4, $5::uuid[])).id", [...message, fileIds])
      : await call<string>(q, "(public.message_post($1, $2::jsonb, $3, $4)).id", message);
    // The draft goes with it. The composer clears it too, but offline that word is lost, and it would be sent twice.
    if (await composerReady(q)) {
      await q.query("select public.message_save_draft(d.channel_id, '', '[]') from public.message_drafts d where d.channel_id = $1 and d.user_id = $2 and d.text = $3", [
        channelId,
        viewer.id,
        typed.text,
      ]);
    }
    return readRow(q, id);
  });
}

/** Why these files can't be sent, or null: each is the sender's own, and what was uploaded is what was declared. */
async function notReady(fileIds: string[]): Promise<string | null> {
  if (!fileIds.length) return null;
  const store = messageFileStore();
  if (!store || fileIds.length > 10 || fileIds.some((f) => !UUID.test(f))) return "A file isn't ready to send.";
  const r = await tryAsViewer((q) =>
    rows<{ path: string; mime: string; size: number }>(q, "select f.storage_path as path, f.mime, f.size::int as size from public.message_files f where f.id = any($1::uuid[])", [fileIds]),
  );
  if (r.error || r.data.length !== new Set(fileIds).size) return "A file isn't ready to send.";
  const whole = await Promise.all(
    r.data.map(async (f) => {
      const got = await store.arrived(f.path).catch(() => null);
      return got !== null && (got.size ?? f.size) === f.size && (got.mime ?? f.mime) === f.mime;
    }),
  );
  return whole.every(Boolean) ? null : "A file didn't finish uploading. Take it off and attach it again.";
}

export async function editMessage(messageId: string, typed: Typed): Promise<Result<MessageRow>> {
  if (!UUID.test(messageId)) return { ok: false, error: "That message isn't there anymore." };
  const wrong = wrongWith(typed);
  if (wrong) return { ok: false, error: wrong };
  const r = await tryAsViewer(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
    await q.query("select public.message_edit($1, $2::jsonb, $3)", [messageId, JSON.stringify(body), bodyText]);
    return readRow(q, messageId);
  });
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

// ───────────────────────────── Slice 2 ─────────────────────────────

/** Adds or removes the caller's reaction. Only Spector's standard emoji. */
export async function react(messageId: string, emoji: string, on: boolean): Promise<Result<MessageRow>> {
  if (!UUID.test(messageId) || !isKnownEmoji(emoji)) return { ok: false, error: "That reaction can't be added." };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.message_react($1, $2, $3)", [messageId, emoji, on]);
    return readRow(q, messageId);
  });
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

export async function pin(messageId: string, pinned: boolean): Promise<Result<MessageRow>> {
  if (!UUID.test(messageId)) return { ok: false, error: "That message isn't there anymore." };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.message_pin($1, $2)", [messageId, pinned]);
    return readRow(q, messageId);
  });
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

export async function setTopic(channelId: string, topic: string): Promise<Result<null>> {
  if (!UUID.test(channelId)) return { ok: false, error: "That conversation isn't open to you." };
  if (topic.trim().length > 250) return { ok: false, error: "A topic can be up to 250 characters." };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.channel_set_topic($1, $2)", [channelId, topic]);
    return null;
  });
  if (r.error?.code === "22001") return { ok: false, error: "A topic can be up to 250 characters." };
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: null };
}

/** Keeps what the caller typed in a conversation, for when they come back; empty forgets it. */
export async function saveDraft(channelId: string, typed: Typed): Promise<void> {
  if (!UUID.test(channelId) || typeof typed?.text !== "string" || typed.text.length > MESSAGE_LIMIT || !Array.isArray(typed.mentions)) return;
  await tryAsViewer((q) => q.query("select public.message_save_draft($1, $2, $3::jsonb)", [channelId, typed.text, JSON.stringify(picksOf(typed.mentions))]));
}

export interface Scheduled {
  id: string;
  channelId: string;
  bodyText: string;
  sendAt: string;
}

export async function scheduleMessage(channelId: string, typed: Typed, sendAt: string): Promise<Result<Scheduled>> {
  if (!UUID.test(channelId) || Number.isNaN(Date.parse(sendAt))) return { ok: false, error: "Pick a time to send it." };
  const wrong = wrongWith(typed);
  if (wrong) return { ok: false, error: wrong };
  const r = await tryAsViewer(async (q, viewer) => {
    const { body, bodyText } = await compose(q, viewer.firm.id, typed);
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
  if (!UUID.test(id)) return { ok: false, error: "That message was already sent or canceled." };
  const r = await tryAsViewer(async (q) => {
    await q.query("select public.message_unschedule($1)", [id]);
    return null;
  });
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: null };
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
  if (!UUID.test(channelId) || files.length === 0 || files.length > 10) return { ok: false, error: "Attach from one to ten files." };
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
  if (!Array.isArray(fileIds) || !fileIds.length || fileIds.length > 10 || fileIds.some((f) => !UUID.test(f))) return;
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
  if (!UUID.test(channelId)) return { ok: false, error: "Couldn't load the pins." };
  try {
    return { ok: true, data: await pinnedIn(channelId) };
  } catch {
    return { ok: false, error: "Couldn't load the pins." };
  }
}

export async function channelFiles(channelId: string): Promise<Result<SharedFile[]>> {
  if (!UUID.test(channelId)) return { ok: false, error: "Couldn't load the files." };
  try {
    return { ok: true, data: await filesIn(channelId) };
  } catch {
    return { ok: false, error: "Couldn't load the files." };
  }
}
