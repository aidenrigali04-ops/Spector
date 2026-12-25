import "server-only";
import { composeMessage, isRecord, MESSAGE_LIMIT, MESSAGE_TOO_LONG, toMarkup, type MentionPick, type MessageBody, type MessageRow, type Typed } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { pgCode, row, rows, tryAsViewer, type DbError } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { openRecords } from "./chips";
import { MESSAGE_COLUMNS } from "./rows";

/* What Messages' writes share: their answers, their refusals in words, and a message made from what was typed. */

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (id: unknown): id is string => typeof id === "string" && ID.test(id);

export const GONE = "That message isn't there anymore.";
export const CLOSED = "That conversation isn't open to you.";
const MAX_MENTIONS = 50;

/** What Messages' functions raise is worded for people. */
const FOR_PEOPLE = new Set(["42501", "22023", "22001"]);

/** Why the database refused, in its own words when they're for people. */
export const refusal = (err: DbError): string => (err.code && FOR_PEOPLE.has(err.code) ? err.message : "That didn't go through. Try again.");

/** Runs a write as the viewer. */
export async function asResult<T>(write: (q: Queryable, viewer: Viewer) => Promise<T>): Promise<Result<T>> {
  const r = await tryAsViewer(write);
  return r.error ? { ok: false, error: refusal(r.error) } : { ok: true, data: r.data };
}

/** Runs a read as the viewer; what went wrong is only that it didn't load. */
export async function asLoaded<T>(read: () => Promise<T | null>, error: string): Promise<Result<T>> {
  try {
    const data = await read();
    return data === null ? { ok: false, error } : { ok: true, data };
  } catch {
    return { ok: false, error };
  }
}

/** A message as the browser holds it, read as the viewer after a write. */
export async function readRow(q: Queryable, id: string): Promise<MessageRow> {
  const found = await row<MessageRow>(q, `select ${MESSAGE_COLUMNS} from public.channel_messages m where m.id = $1`, [id]);
  if (!found) throw Object.assign(new Error(GONE), { code: "42501" });
  return found;
}

/** What's wrong with what was typed, or null. Beside a file, it may be empty. */
export function wrongWith(typed: Typed, besideFiles = false): string | null {
  // A page opened before an update to Spector sends messages the way it did then.
  if (typeof typed?.text !== "string" || !Array.isArray(typed.mentions)) return "Spector has been updated. Reload the page and try again.";
  if (typed.text.length > MESSAGE_LIMIT) return MESSAGE_TOO_LONG;
  if (!besideFiles && !typed.text.trim()) return "A message can't be empty.";
  return null;
}

/** The people and records picked with @, down to what a pick is. The newest are kept when there are too many. */
export const picksOf = (mentions: MentionPick[]): MentionPick[] =>
  mentions
    .filter((m) => isId(m?.id) && typeof m.label === "string" && m.label.length > 0 && m.label.length <= 200 && (m.kind === undefined || isRecord(m.kind, m.id)))
    .slice(-MAX_MENTIONS)
    .map(({ id, label, kind }) => (kind ? { id, label, kind } : { id, label }));

/**
 * The message for what was typed. Only the firm's people are mentioned, each by the name they have now, and only a
 * record its writer may open becomes a chip; anything else stays the words they typed. Edited, a message keeps the
 * chips it had (`was`), whether its writer may still open them or not.
 */
export async function compose(q: Queryable, firmId: string, typed: Typed, was?: MessageBody) {
  const picks = picksOf(typed.mentions);
  const named = picks.filter((p) => !p.kind);
  const people = named.length
    ? await rows<{ id: string; name: string }>(
        q,
        `select wm.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name
         from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
         where wm.workspace_id = $1 and wm.user_id = any($2::uuid[])`,
        [firmId, named.map((p) => p.id)],
      )
    : [];
  const names = new Map(people.map((p) => [p.id, p.name]));
  const open = await openRecords(q, picks.filter((p) => p.kind));
  for (const m of was ? toMarkup(was).mentions : []) if (m.kind) open.add(m.id);
  const mentions = picks.flatMap((p) => (p.kind ? (open.has(p.id) ? [p] : []) : names.has(p.id) ? [{ ...p, name: names.get(p.id)! }] : []));
  return composeMessage({ text: typed.text, mentions });
}

/** A reply: any message of its thread, and whether the conversation gets it too. */
export interface ReplyTo {
  to: string;
  alsoInChannel: boolean;
}

/** A message as the browser sends it. */
export interface PostBody {
  /** Who wrote it. */
  from: string;
  channel: string;
  typed: Typed;
  clientMsgId: string;
  files: string[];
  reply: ReplyTo | null;
}

/** What came of a send. `later`: nothing is wrong with the message, so the same one may go through in a while. */
export type Sent = { ok: true; data: MessageRow } | { ok: false; error: string; later?: true };

/** The database was away, busy or restarting: Postgres's own codes for that, or its driver's for no answer. */
export const passing = (code?: string) => /^(08|40|53|55|57|58|E|CONN)/.test(code ?? "");

/**
 * Runs a send, and once more if the same send got there first. Two at once don't see each other, and the second is
 * refused when the first is stored; asked again, the database finds the stored message and gives it back.
 */
export async function postOnce(post: (q: Queryable, viewer: Viewer) => Promise<MessageRow>): Promise<Sent> {
  let r = await tryAsViewer(post);
  if (pgCode(r.error) === "23505") r = await tryAsViewer(post);
  if (!r.error) return { ok: true, data: r.data };
  // Not the database's word: something broke on the way to it.
  if (!r.error.code) throw new Error(r.error.message);
  return { ok: false, error: refusal(r.error), ...(passing(r.error.code) ? { later: true } : {}) };
}
