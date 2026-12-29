import { recalledExcerpt, type RecallRequest, type RecallResult, type RecallSource } from "@spector/core";
import type { Queryable, SpectorDb } from "../types";
import { CONTEXT_HISTORY_TURNS, TURN_FILTER } from "./chat-context";
import { isUuid } from "./clients";
import type { Actor } from "./errors";

/**
 * Chat recall (20261223002000): earlier work a member refers to, found among the chats they can already open.
 * Every read runs as the member (`db.asMember`), so the conversations and messages rules decide: their own chats
 * and chats shared with them, behind the matter wall. A chat they can't open is never found, and its title never
 * comes back.
 *
 * - Picked with @: the chat is used as given, with no search (its best match for `about`, else its newest answer).
 * - This chat: its answers older than the history window (the window's turns are in the turn's history already),
 *   best match for `about`, newest first on ties.
 * - Other chats: the current matter's chats and chats with no matter; another matter's only when the message names
 *   that matter or its client. "Last chat" is the most recent of them with an answer. Otherwise full-text rank on
 *   the title and the answers, newest first on ties; two chats whose scores are within RECALL_TIE of each other
 *   are "ambiguous", for the member to pick.
 */

/** Two chats whose match scores are within this share of the top one match about equally. */
export const RECALL_TIE = 0.2;
/** A chat with no title is named so. */
const UNTITLED = "Untitled chat";
/** At most this many chats are ranked. */
const RANKED_MAX = 50;

interface Candidate {
  conversationId: string;
  messageId: string;
  title: string | null;
  matterName: string | null;
  at: string;
  score: number;
  text: string;
}

const ISO = (col: string) => `to_char(${col} at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** `about` as an OR of its English lexemes, so a few right words match without every word; null when none. */
const QUERY = `nullif(replace(plainto_tsquery('english', $QUERY)::text, ' & ', ' | '), '')::tsquery`;

/** An answer's score for the query: the chat's title (weight A) and the answer's text (weight D). */
const SCORE = (query: string) =>
  `coalesce(ts_rank(setweight(to_tsvector('english', coalesce(c.title, '')), 'A') || m.search, ${query}), 0)::float8`;

const SELECT = (query: string) => `
  select c.id::text as "conversationId", m.id::text as "messageId", c.title, mt.name as "matterName",
         ${ISO("m.created_at")} as at, ${SCORE(query)} as score, public.message_plain_text(m.content) as text
  from public.messages m
  join public.conversations c on c.id = m.conversation_id
  left join public.matters mt on mt.id = c.matter_id`;

const IS_ANSWER = `m.role = 'assistant' and m.content->>'kind' = 'answer'`;

const source = (c: Candidate): RecallSource => ({
  conversationId: c.conversationId,
  messageId: c.messageId,
  title: c.title?.trim() || UNTITLED,
  matterName: c.matterName,
  at: c.at,
});

const found = (c: Candidate): RecallResult => ({ kind: "found", source: source(c), text: recalledExcerpt(c.text) });

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `text` names `name` as a whole phrase, any case. */
function names(text: string, name: string): boolean {
  const trimmed = name.trim();
  if (trimmed === "") return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(trimmed).replace(/\s+/g, "\\s+")}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** The matters the member can read whose name, or whose client's name, the message names. */
async function namedMatters(q: Queryable, firmId: string, text: string): Promise<string[]> {
  const r = await q.query<{ id: string; name: string; client: string | null }>(
    `select mt.id::text as id, mt.name, cl.name as client
     from public.matters mt left join public.clients cl on cl.id = mt.client_id
     where mt.workspace_id = $1`,
    [firmId],
  );
  return r.rows.filter((m) => names(text, m.name) || (m.client !== null && names(text, m.client))).map((m) => m.id);
}

/** The best answer in one chat: the best match for `about`, newest first; with no match, its newest answer. */
async function bestIn(q: Queryable, conversationId: string, about: string, excluded: string[] = []): Promise<Candidate | null> {
  const query = QUERY.replace("$QUERY", "$2");
  const r = await q.query<Candidate>(
    `${SELECT(query)}
     where m.conversation_id = $1 and ${IS_ANSWER} and not (m.id = any($3::uuid[]))
     order by score desc, m.created_at desc, m.id desc
     limit 1`,
    [conversationId, about, excluded],
  );
  return r.rows[0] ?? null;
}

/**
 * The messages of this chat inside the history window: the last CONTEXT_HISTORY_TURNS turns. The member's question
 * for this turn, when it is already stored, is not one of them (the turn's history was read before it).
 */
async function windowIds(q: Queryable, conversationId: string, text: string): Promise<string[]> {
  const r = await q.query<{ id: string; role: string; text: string | null }>(
    `select id::text as id, role::text as role, content->>'text' as text from public.messages
     where conversation_id = $1 and ${TURN_FILTER}
     order by created_at desc, id desc
     limit $2`,
    [conversationId, CONTEXT_HISTORY_TURNS + 1],
  );
  const rows = r.rows[0]?.role === "user" && r.rows[0].text?.trim() === text.trim() ? r.rows.slice(1) : r.rows;
  return rows.slice(0, CONTEXT_HISTORY_TURNS).map((row) => row.id);
}

/**
 * Records the chats an answer drew recalled material from (`messages.recalled_from`), for audit. Does nothing to a
 * message the member can't write, or to one that isn't an answer.
 */
export async function saveRecalledFrom(db: SpectorDb, m: Actor, messageId: string, conversationIds: readonly string[]): Promise<void> {
  const ids = conversationIds.filter(isUuid);
  if (!isUuid(messageId) || ids.length === 0) return;
  await db.asMember(m.userId, (q) =>
    q.query(
      `update public.messages set recalled_from = $2::uuid[]
       where id = $1 and workspace_id = $3 and role = 'assistant' and content->>'kind' = 'answer'`,
      [messageId, ids, m.firmId],
    ),
  );
}

/**
 * Finds the earlier work a turn refers to (`req`), for the member, from the chat `conversationId`. `text` is the
 * member's message, read for a matter or client it names. A chat the member can't open is never found, nor is one of
 * `without` (chats of a client who declined AI use: web's server/ai/consent.ts says which).
 */
export async function findRecall(
  db: SpectorDb,
  m: Actor,
  conversationId: string,
  req: RecallRequest,
  text: string,
  without: readonly string[] = [],
): Promise<RecallResult> {
  if (!isUuid(conversationId)) return { kind: "none" };
  const about = req.about.trim();
  return db.asMember(m.userId, async (q): Promise<RecallResult> => {
    const current = (
      await q.query<{ matterId: string | null; client: boolean }>(
        `select matter_id::text as "matterId", client_id is not null as client from public.conversations where id = $1 and workspace_id = $2`,
        [conversationId, m.firmId],
      )
    ).rows[0];
    // A client chat recalls nothing, and is never recalled, until recall knows about clients (D1).
    if (!current || current.client) return { kind: "none" };

    // Picked with @: used as given. The first one the member can open; none of them, nothing.
    if (req.picked.length > 0) {
      for (const id of req.picked) {
        if (!isUuid(id) || without.includes(id)) continue;
        const open = await q.query("select 1 from public.conversations where id = $1 and workspace_id = $2 and client_id is null", [
          id,
          m.firmId,
        ]);
        if (open.rows.length === 0) continue;
        const best = await bestIn(q, id, about);
        if (best) return found(best);
      }
      return { kind: "none" };
    }

    if (req.scope === "this_chat") {
      if (about === "") return { kind: "none" };
      const best = await bestIn(q, conversationId, about, await windowIds(q, conversationId, text));
      return best && best.score > 0 ? found(best) : { kind: "none" };
    }

    // Other chats: the current matter's, chats with no matter, and those of a matter the message names.
    const matters = [...new Set([...(current.matterId ? [current.matterId] : []), ...(await namedMatters(q, m.firmId, text))])];
    const scope = `c.workspace_id = $1 and c.id <> $2 and c.id <> all($4::uuid[]) and c.client_id is null and (c.matter_id is null or c.matter_id = any($3::uuid[]))`;

    if (req.last) {
      const last = (
        await q.query<{ id: string }>(
          `select c.id::text as id from public.conversations c
           join public.messages m on m.conversation_id = c.id and ${IS_ANSWER}
           where ${scope}
           group by c.id
           order by max(m.created_at) desc, c.id
           limit 1`,
          [m.firmId, conversationId, matters, without],
        )
      ).rows[0];
      if (!last) return { kind: "none" };
      const best = await bestIn(q, last.id, about);
      return best ? found(best) : { kind: "none" };
    }

    if (about === "") return { kind: "none" };
    const query = QUERY.replace("$QUERY", "$5");
    // Each chat's best answer, then the chats by that score, newest first on ties.
    const ranked = (
      await q.query<Candidate>(
        `select * from (
           select distinct on ("conversationId") *
           from (${SELECT(query)} where ${scope} and ${IS_ANSWER}) x
           order by "conversationId", score desc, at desc
         ) best
         where score > 0
         order by score desc, at desc
         limit ${RANKED_MAX}`,
        [m.firmId, conversationId, matters, without, about],
      )
    ).rows;
    const [top, second] = ranked;
    if (!top) return { kind: "none" };
    if (second && second.score >= top.score * (1 - RECALL_TIE)) {
      const [a, b] = [top, second].sort((x, y) => y.at.localeCompare(x.at));
      return { kind: "ambiguous", options: [source(a!), source(b!)] };
    }
    return found(top);
  });
}
