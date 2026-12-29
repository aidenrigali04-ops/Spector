import "server-only";
import type { ConversationContext as TurnContext } from "@spector/brain";
import type { RecallResult } from "@spector/core";
import { isUuid, type Actor, type SpectorDb } from "@spector/db";
import type { Turn } from "@/lib/chat-server";
import type { SentChip } from "@/lib/smart/sent";
import {
  AI_DECLINED_COPY,
  anyoneDeclinedAi,
  chatsOfClientsWhoDeclinedAi,
  clientInDraftWhoDeclinedAi,
  clientsOnMattersOfWhoDeclinedAi,
  peopleOfClientsWhoDeclinedAi,
  recordsOfClientsWhoDeclinedAi,
  textsNamingWhoDeclinedAi,
} from "@/server/ai/consent";
import { rows } from "@/server/sql";

/*
 * Chat follows a client's choice on AI use, as every other feature does (server/ai/consent.ts). Decided on every
 * question, on the server, before anything of it goes to a model or is kept there: the chat may have been moved to a
 * matter since the last one, and the client may have changed their mind.
 *
 * - A chat on a client who declined, or on a matter or an agreement of theirs, asks a model nothing.
 * - Nor does one that has read their records: what it read is in its earlier messages, which go with each question.
 * - Any other chat works, without them: a record of theirs that was picked has to be taken out, and so does a text that
 *   names them. What Spector would have found by itself (another chat, something remembered, the firm's records on a
 *   name written out) is left out.
 *
 * `/remember` uses no model, so it is never stopped.
 */

export const CHAT_READ_DECLINED_COPY = "This chat has read the records of a client who declined AI use, so Spector can't go on with it. Start a new chat.";
export const RECALL_DECLINED_COPY = "One of the chats you picked is about a client who declined AI use, so Spector can't read it. Take it out, then ask again.";
const TAKE_OUT = "Take it out, then ask again.";
export const namesDeclinedCopy = (client: string) => `This names ${client}, a client who declined AI use, so Spector didn't read it. ${TAKE_OUT}`;
export const earlierNamesDeclinedCopy = (client: string) => `Earlier messages here name ${client}, a client who declined AI use, so Spector can't go on with this chat. Start a new chat.`;

const chipDeclinedCopy = ({ kind, label }: Pick<SentChip, "kind" | "label">): string => {
  if (kind === "client") return `${label} declined AI use, so Spector doesn't read their records. Take the name out, then ask again.`;
  return `${label} ${kind === "person" ? "is with" : "is for"} a client who declined AI use, so Spector can't read ${kind === "person" ? "their record" : "it"}. ${TAKE_OUT}`;
};

/** Why this chat asks a model nothing, whatever is asked in it; null when it does. */
export async function chatDeclined(db: SpectorDb, firmId: string, conversationId: string): Promise<string | null> {
  const why = (await chatsOfClientsWhoDeclinedAi(db, firmId, [conversationId])).get(conversationId);
  return why === undefined ? null : why === "filed" ? AI_DECLINED_COPY : CHAT_READ_DECLINED_COPY;
}

export interface AskedTurn {
  conversationId: string;
  turn: Turn;
  /** The firm's documents it reads, as they read now. */
  documents: readonly { name: string; text: string }[];
  /** What its names are, for the answer. */
  named: NonNullable<TurnContext["named"]>;
  ctx: Pick<TurnContext, "history" | "memories">;
}

export type TurnByChoice = { ok: false; message: string } | { ok: true; named: AskedTurn["named"]; memories: string[] };

/** What was written in these chats: their titles, their questions with the names of what was sent, and what they were summed up as. */
async function writtenIn(db: SpectorDb, firmId: string, chatIds: readonly string[]): Promise<Map<string, string>> {
  const found = await db.asServer((q) =>
    rows<{ id: string; said: string }>(
      q,
      `select c.id, concat_ws(E'\\n\\n', c.title, c.summary, (
         select string_agg(concat_ws(E'\\n', ms.content->>'text', ms.content->'document'->>'name'), E'\\n\\n' order by ms.created_at) from public.messages ms where ms.conversation_id = c.id and ms.role = 'user')) as said
       from public.conversations c where c.workspace_id = $1 and c.id = any($2::uuid[])`,
      [firmId, [...new Set(chatIds)]],
    ),
  );
  return new Map(found.map((r) => [r.id, r.said]));
}

/** What a chip may be a record of: each was opened as the member before this (server/composer/turn.ts). Any other says no id that was looked at. */
const RECORDS: ReadonlySet<SentChip["kind"]> = new Set(["person", "client", "matter", "document"]);

/** Whether a question may go to a model, or why not, and then what may go with it. Throws when it can't be told: nothing is sent then. */
export async function turnByClientChoice(db: SpectorDb, member: Actor, { conversationId, turn, documents, named, ctx }: AskedTurn): Promise<TurnByChoice> {
  const no = (message: string): TurnByChoice => ({ ok: false, message });
  if (!(await anyoneDeclinedAi(db, member.firmId))) return { ok: true, named, memories: ctx.memories };
  const picked = (turn.recall ?? []).filter(isUuid);
  const chats = await chatsOfClientsWhoDeclinedAi(db, member.firmId, [conversationId, ...picked]);
  const here = chats.get(conversationId);
  if (here) return no(here === "filed" ? AI_DECLINED_COPY : CHAT_READ_DECLINED_COPY);

  // What was picked for it: names in the box, documents, other chats.
  const chips = (turn.chips ?? []).filter((c) => RECORDS.has(c.kind) && c.id !== null && isUuid(c.id));
  const reads = turn.reads ?? [];
  const declined = await recordsOfClientsWhoDeclinedAi(db, member.firmId, [...chips.map((c) => c.id!), ...reads.map((r) => r.id)]);
  const chip = chips.find((c) => declined.has(c.id!));
  if (chip) return no(chipDeclinedCopy(chip));
  const read = reads.find((r) => declined.has(r.id));
  if (read) return no(chipDeclinedCopy({ kind: "document", label: read.name }));
  const names = (texts: readonly string[]) => clientInDraftWhoDeclinedAi(db, member, texts.join("\n\n"));
  // Said only of a chat they can open; one they can't is not found, as it always is.
  const opens = picked.length ? (await db.asMember(member.userId, (q) => rows<{ id: string }>(q, "select id from public.conversations where workspace_id = $1 and id = any($2::uuid[])", [member.firmId, picked]))).map((c) => c.id) : [];
  if (opens.some((id) => chats.has(id)) || (opens.length && (await names([...(await writtenIn(db, member.firmId, opens)).values()])))) return no(RECALL_DECLINED_COPY);

  // What was written or sent with it, and what was written here before.
  const inTurn = await names([turn.text, turn.document?.name ?? "", turn.document?.text ?? "", ...documents.flatMap((d) => [d.name, d.text])]);
  if (inTurn) return no(namesDeclinedCopy(inTurn));
  const { opening, summary, turns } = ctx.history;
  const before = await names([opening ?? "", summary ?? "", ...turns.flatMap((t) => (t.role === "user" ? [t.text] : []))]);
  if (before) return no(earlierNamesDeclinedCopy(before));

  // Someone on a matter of theirs may be named here, and so may a client who is; what they are to that matter isn't said.
  const of = (kind: SentChip["kind"]) => chips.flatMap((c) => (c.kind === kind ? [c.id!] : []));
  const onTheirs = new Set([...(await peopleOfClientsWhoDeclinedAi(db, member.firmId, of("person"))), ...(await clientsOnMattersOfWhoDeclinedAi(db, member.firmId, of("client")))]);
  const unsaid = new Set(chips.filter((c) => onTheirs.has(c.id!)).map((c) => c.label));
  const naming = await textsNamingWhoDeclinedAi(db, member.firmId, [...ctx.memories, ...named.map((n) => n.is)], "asClient");
  return { ok: true, named: named.filter((n) => !unsaid.has(n.name) && !naming.has(n.is)), memories: ctx.memories.filter((m) => !naming.has(m)) };
}

/** How many chats of clients who declined are passed over before nothing is said to be found. */
const PASSED_OVER = 8;

/**
 * Earlier work, as `find` finds it, from no chat that wouldn't go on itself: one of a client who declined AI use, or one
 * whose questions or answer name them. Those are passed over without a word, whether or not the person can open the client.
 */
export async function recallByClientChoice(db: SpectorDb, { firmId }: Pick<Actor, "firmId">, find: (without: string[]) => Promise<RecallResult>): Promise<RecallResult> {
  if (!(await anyoneDeclinedAi(db, firmId))) return find([]);
  const without = new Set<string>();
  for (let i = 0; i <= PASSED_OVER; i++) {
    const found = await find([...without]);
    if (found.kind === "none") return found;
    const ids = (found.kind === "found" ? [found.source] : found.options).map((s) => s.conversationId);
    // This chat's own earlier answers are found whatever is left out.
    if (ids.some((id) => without.has(id))) break;
    const texts = await writtenIn(db, firmId, ids);
    if (found.kind === "found") texts.set(ids[0]!, `${texts.get(ids[0]!) ?? ""}\n\n${found.text}`);
    const [chats, naming] = [await chatsOfClientsWhoDeclinedAi(db, firmId, ids), await textsNamingWhoDeclinedAi(db, firmId, [...texts.values()], "asClient")];
    const theirs = ids.filter((id) => chats.has(id) || naming.has(texts.get(id) ?? ""));
    if (!theirs.length) return found;
    for (const id of theirs) without.add(id);
  }
  return { kind: "none" };
}

/**
 * What the box says before anyone types, for the chat it's in or for what a new one is about; null when Spector answers
 * there. Read as the member first: nothing is said of what they can't open.
 */
export async function boxDeclined(db: SpectorDb, member: Actor, about: { kind: "chat" | "client" | "matter"; id: string }): Promise<string | null> {
  const table = { chat: "conversations", client: "clients", matter: "matters" }[about.kind];
  const opens = await db.asMember(member.userId, (q) => rows(q, `select 1 from public.${table} where workspace_id = $1 and id = $2`, [member.firmId, about.id]));
  if (!opens.length) return null;
  if (about.kind === "chat") return chatDeclined(db, member.firmId, about.id);
  return (await recordsOfClientsWhoDeclinedAi(db, member.firmId, [about.id])).size ? AI_DECLINED_COPY : null;
}
