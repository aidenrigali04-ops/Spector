import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import { isRlsRefusal, pgCode, type Actor } from "./errors";

/**
 * A member's answer preferences and remembered items (C6). Every read and write runs as the member, with
 * row-level security: only the member reads or changes their own; a matter item also needs the matter
 * (`can_read_matter`). A walled matter, a missing one and another member's item all answer the same
 * (`[]` or `"not_allowed"`).
 */

export type AnswerLength = "short" | "standard";
export type CitationStyle = "bluebook" | "plain";

export interface Preferences {
  answerLength: AnswerLength;
  /** Used when a matter sets no jurisdiction. Null: none. */
  defaultJurisdiction: string | null;
  citationStyle: CitationStyle;
}

export const DEFAULT_PREFERENCES: Preferences = {
  answerLength: "standard",
  defaultJurisdiction: null,
  citationStyle: "bluebook",
};

/** The database's limits. */
export const JURISDICTION_MAX = 120;
export const MEMORY_TEXT_MAX = 500;

export interface MemoryRow {
  id: string;
  text: string;
  /** The matter it belongs to; null for an item that applies to all the member's chats. */
  matterId: string | null;
  matterName: string | null;
  /** ISO time. */
  createdAt: string;
}

export type MemoryChange = "ok" | "not_allowed" | "invalid";

/** The member's preferences, or the defaults when they have saved none. */
export function getPreferences(db: SpectorDb, m: Actor): Promise<Preferences> {
  return db.asMember(m.userId, (q) => preferencesIn(q, m));
}

/** `getPreferences` inside a transaction already running as the member. */
export async function preferencesIn(q: Queryable, m: Actor): Promise<Preferences> {
  const r = await q.query<Preferences>(
    `select answer_length as "answerLength", default_jurisdiction as "defaultJurisdiction", citation_style as "citationStyle"
     from public.member_preferences where user_id = $1 and workspace_id = $2`,
    [m.userId, m.firmId],
  );
  return r.rows[0] ?? { ...DEFAULT_PREFERENCES };
}

/** Saves the member's preferences. A blank jurisdiction clears it. */
export async function setPreferences(
  db: SpectorDb,
  m: Actor,
  p: Preferences,
): Promise<"ok" | "invalid"> {
  const jurisdiction = p.defaultJurisdiction?.trim() || null;
  if (
    !["short", "standard"].includes(p.answerLength) ||
    !["bluebook", "plain"].includes(p.citationStyle) ||
    (jurisdiction !== null && jurisdiction.length > JURISDICTION_MAX)
  ) {
    return "invalid";
  }
  await db.asMember(m.userId, (q) =>
    q.query(
      `insert into public.member_preferences (user_id, workspace_id, answer_length, default_jurisdiction, citation_style)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id) do update set workspace_id = excluded.workspace_id, answer_length = excluded.answer_length,
         default_jurisdiction = excluded.default_jurisdiction, citation_style = excluded.citation_style`,
      [m.userId, m.firmId, p.answerLength, jurisdiction, p.citationStyle],
    ),
  );
  return "ok";
}

interface RawMemory extends Omit<MemoryRow, "createdAt"> {
  createdAt: Date | string;
}

/**
 * The member's remembered items, newest first. `matterId` undefined: all of them; null: only those for all
 * chats; a matter id: those for all chats plus that matter's.
 */
export function listMemories(
  db: SpectorDb,
  m: Actor,
  opts: { matterId?: string | null; limit?: number } = {},
): Promise<MemoryRow[]> {
  return db.asMember(m.userId, (q) => memoriesIn(q, m, opts));
}

/** `listMemories` inside a transaction already running as the member. */
export async function memoriesIn(
  q: Queryable,
  m: Actor,
  opts: { matterId?: string | null; limit?: number } = {},
): Promise<MemoryRow[]> {
  const { matterId } = opts;
  if (typeof matterId === "string" && !isUuid(matterId)) return [];
  const scope =
    matterId === undefined
      ? ""
      : matterId === null
        ? "and x.matter_id is null"
        : "and (x.matter_id is null or x.matter_id = $3)";
  const params: unknown[] = [m.userId, m.firmId];
  if (typeof matterId === "string") params.push(matterId);
  const limit = opts.limit === undefined ? "" : `limit ${Math.max(1, Math.trunc(opts.limit))}`;
  const r = await q.query<RawMemory>(
    `select x.id::text as id, x.text, x.matter_id::text as "matterId", mt.name as "matterName", x.created_at as "createdAt"
       from public.member_memories x
       left join public.matters mt on mt.id = x.matter_id
       where x.user_id = $1 and x.workspace_id = $2 ${scope}
       order by x.created_at desc, x.id desc ${limit}`,
    params,
  );
  return r.rows.map((x) => ({
    ...x,
    createdAt: (x.createdAt instanceof Date ? x.createdAt : new Date(x.createdAt)).toISOString(),
  }));
}

/** Remembers `text` for the member: for one matter's chats, or for all their chats (`matterId: null`). */
export async function addMemory(
  db: SpectorDb,
  m: Actor,
  input: { text: string; matterId: string | null },
): Promise<MemoryChange> {
  const text = input.text.trim();
  if (text.length === 0 || text.length > MEMORY_TEXT_MAX) return "invalid";
  if (input.matterId !== null && !isUuid(input.matterId)) return "not_allowed";
  try {
    await db.asMember(m.userId, (q) =>
      q.query(
        `insert into public.member_memories (user_id, workspace_id, matter_id, text) values ($1, $2, $3, $4)`,
        [m.userId, m.firmId, input.matterId, text],
      ),
    );
    return "ok";
  } catch (err) {
    if (pgCode(err) === "23503" || isRlsRefusal(err)) return "not_allowed";
    throw err;
  }
}

/** Deletes one of the member's remembered items. */
export async function deleteMemory(
  db: SpectorDb,
  m: Actor,
  id: string,
): Promise<"ok" | "not_allowed"> {
  if (!isUuid(id)) return "not_allowed";
  const r = await db.asMember(m.userId, (q) =>
    q.query(
      `delete from public.member_memories where id = $1 and user_id = $2 and workspace_id = $3`,
      [id, m.userId, m.firmId],
    ),
  );
  return (r.affectedRows ?? 0) > 0 ? "ok" : "not_allowed";
}
