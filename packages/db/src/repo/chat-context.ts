import { CHECK_KINDS, citationStatusWord, type CitationView } from "@spector/core";
import type { Actor } from "./errors";
import type { Queryable, SpectorDb } from "../types";
import { isUuid } from "./clients";
import type { AssistantMessageContent, MessageContent, UserMessageContent } from "./conversations";
import { clientContextIn } from "./client-notes";
import { memoriesIn, preferencesIn } from "./memory";

/**
 * What a conversation turn may draw on: the same shape as `ConversationContext` in `@spector/brain`
 * (`converse()` takes this object as `ctx`). Built in SQL as the signed-in member, so the model is given
 * only what `can_read_conversation`, `can_read_matter` and the run policies let that member read.
 */
export interface ConversationContext {
  documents: { name: string; text: string }[];
  /** The conversation's matter, or null for an unfiled chat. */
  matterId: string | null;
  /** The facts on the fact sheet (retired ones left out), each with the version read, which the answer's reference keeps. */
  facts: { id: string; label: string; value: string; versionId: string }[];
  checks: { runRef: string; documentName: string; line: string }[];
  jurisdiction: string | null;
  /** The firm's time zone (`workspaces.timezone`), for today's date; null when the member can't read it. */
  timezone: string | null;
  preferences: { answerLength: "short" | "standard"; citationStyle: "bluebook" | "plain" };
  memories: string[];
  /** The firm's notes on the client of the chat's matter (`clientContextFor`); empty for an unfiled chat. */
  clientContext: string[];
  /**
   * On an assistant turn, read from the stored answer. `general`: Spector's reply was a general answer (its `kind`)
   * that holds no document's words, so a general answer may see it. `writtenFrom`: it is a text the member asked for,
   * and the names of the documents it was written from (empty, and `general` too, when there were none).
   */
  history: {
    summary: string | null;
    /** The chat's first message, when it is older than `turns` and no summary holds it yet: where the member set out the matter. */
    opening?: string;
    turns: { role: "user" | "assistant"; text: string; general?: true; writtenFrom?: string[]; checked?: string[] }[];
  };
}

/** The history turns sent with a question (the plan's Choice 6; brain's `HISTORY_TURNS`). */
export const CONTEXT_HISTORY_TURNS = 6;
/** Filed checks given to the model, newest filed first. */
export const CONTEXT_CHECKS_MAX = 20;
/** Remembered items given to the model: the newest, each at most 500 characters (the database's limit). */
export const CONTEXT_MEMORIES_MAX = 20;
/** Once the stored turns not yet summarized pass this many characters, all but the last six are summarized. */
export const SUMMARIZE_AFTER_CHARS = 24_000;

/** Not a turn: an error reply, and a `/remember` with its reply (never sent to the model). */
export const TURN_FILTER = `role in ('user', 'assistant')
       and not (role = 'assistant' and content->>'kind' = 'error')
       and coalesce(content->>'slash', '') <> 'remember'`;

/**
 * The context for the next turn of a conversation, or null when the member can't read it (the same answer
 * as an unknown id). `documents` are the turn's documents as the browser sent them; they are passed through.
 * Call it before `addMessage` stores the new question, so the question isn't in its own history.
 */
export async function buildChatContext(
  db: SpectorDb,
  m: Actor,
  conversationId: string,
  documents: { name: string; text: string }[],
): Promise<ConversationContext | null> {
  if (!isUuid(conversationId)) return null;
  return db.asMember(m.userId, async (q) => {
    const conv = (
      await q.query<{ matterId: string | null; summary: string | null; timezone: string | null }>(
        `select matter_id::text as "matterId", summary, (select w.timezone from public.workspaces w where w.id = $2) as timezone
         from public.conversations where id = $1 and workspace_id = $2 and private.can_read_conversation(id)`,
        [conversationId, m.firmId],
      )
    ).rows[0];
    if (!conv) return null;
    const facts = await matterFacts(q, conv.matterId);
    const prefs = await preferencesIn(q, m);
    const memories = await memoriesIn(q, m, { matterId: conv.matterId, limit: CONTEXT_MEMORIES_MAX });
    return {
      documents: documents.map((d) => ({ name: d.name, text: d.text })),
      matterId: conv.matterId,
      facts: facts.map(({ id, label, value, versionId }) => ({ id, label, value, versionId })),
      checks: await filedChecks(q, conv.matterId),
      jurisdiction: jurisdictionOf(facts) ?? prefs.defaultJurisdiction,
      timezone: conv.timezone,
      preferences: { answerLength: prefs.answerLength, citationStyle: prefs.citationStyle },
      // Oldest first, as the member said them.
      memories: memories.map((x) => x.text).reverse(),
      clientContext: conv.matterId === null ? [] : await clientContextIn(q, m, conv.matterId),
      history: await historyOf(q, conversationId, conv.summary),
    };
  });
}

/** Checks filed to the conversation's matter that the member can read (RLS on verification_runs), with their counts line. */
async function filedChecks(q: Queryable, matterId: string | null): Promise<ConversationContext["checks"]> {
  if (matterId === null) return [];
  const r = await q.query<{ runRef: string; documentName: string; line: string }>(
    `select run_ref as "runRef", coalesce(document_name, '') as "documentName", summary->>'line' as line
     from public.verification_runs
     where matter_id = $1 and task = 'cite_check' and run_ref is not null and summary->>'line' is not null
     order by filed_at desc nulls last, started_at desc
     limit $2`,
    [matterId, CONTEXT_CHECKS_MAX],
  );
  return r.rows;
}

/** The matter's fact sheet the member can read (RLS on matter_facts), oldest first. A retired fact isn't on it. */
async function matterFacts(q: Queryable, matterId: string | null): Promise<{ id: string; kind: string; label: string; value: string; versionId: string }[]> {
  if (matterId === null) return [];
  const r = await q.query<{ id: string; kind: string; label: string; value: string; versionId: string }>(
    `select id::text as id, kind, label, value, current_version_id::text as "versionId"
     from public.matter_facts where matter_id = $1 and retired_at is null order by created_at, id`,
    [matterId],
  );
  return r.rows;
}

/** The matter's jurisdiction: its most recently added jurisdiction fact. Null without one (the member's default is used). */
function jurisdictionOf(facts: { kind: string; value: string }[]): string | null {
  return facts.filter((f) => f.kind === "jurisdiction").at(-1)?.value ?? null;
}

/** The most of a chat's first message kept in front of the model once it is older than the last six turns. */
export const CONTEXT_OPENING_MAX_CHARS = 6_000;

/**
 * The summary, the last six turns, and the chat's first message while neither holds it. A long chat used to lose
 * the message that set out the matter after three exchanges, until the summary caught up at 24,000 characters.
 */
async function historyOf(q: Queryable, conversationId: string, summary: string | null): Promise<ConversationContext["history"]> {
  const turns = await lastTurns(q, conversationId);
  if (summary || turns.length < CONTEXT_HISTORY_TURNS) return { summary, turns };
  const first = await q.query<{ text: string | null; turns: number }>(
    `select (select content->>'text' from public.messages
             where conversation_id = $1 and role = 'user' and ${TURN_FILTER}
             order by created_at, id limit 1) as text,
            (select count(*)::int from public.messages where conversation_id = $1 and ${TURN_FILTER}) as turns`,
    [conversationId],
  );
  const opening = first.rows[0]?.text?.trim() ?? "";
  if (opening === "" || (first.rows[0]?.turns ?? 0) <= CONTEXT_HISTORY_TURNS) return { summary, turns };
  return { summary, opening: opening.slice(0, CONTEXT_OPENING_MAX_CHARS), turns };
}

/**
 * The last six turns, oldest first, as text. Error replies are not turns. Each comes with the turn before it
 * (over the whole chat, so the first of the six has one too): a reply is marked general only when it answers
 * a question sent with no document (`holdsNoDocument`).
 */
async function lastTurns(q: Queryable, conversationId: string): Promise<ConversationContext["history"]["turns"]> {
  const r = await q.query<TurnRow>(
    `select role, content, prev_role, prev_content from (
       select role::text as role, content, created_at, id,
              lag(role::text) over w as prev_role, lag(content) over w as prev_content
       from public.messages
       where conversation_id = $1 and ${TURN_FILTER}
       window w as (order by created_at, id)
     ) t
     order by created_at desc, id desc
     limit $2`,
    [conversationId, CONTEXT_HISTORY_TURNS],
  );
  return r.rows
    .reverse()
    .map(turnOf)
    .filter((t) => t.text !== "");
}

interface TurnRow {
  role: "user" | "assistant";
  content: MessageContent;
  /** The turn before it, when read (`lastTurns`); without it no reply is general. */
  prev_role?: string | null;
  prev_content?: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A stored reply's general answer, whatever it was made of; null for any other reply. */
function generalAnswerOf(row: TurnRow): Record<string, unknown> | null {
  const c: unknown = row.content;
  return isObject(c) && c.kind === "answer" && isObject(c.answer) && c.answer.kind === "general" ? c.answer : null;
}

/** The documents a stored text was written from; undefined when it isn't a text the member asked for. */
function writtenFrom(answer: Record<string, unknown> | null): string[] | undefined {
  const from = answer?.writtenFrom;
  return Array.isArray(from) ? from.filter((name): name is string => typeof name === "string") : undefined;
}

/**
 * A stored reply a general answer may see: its answer has `kind: "general"` (no migration needed), it wasn't written
 * from a document, and the question it answers was sent with none, attached or named. General answers stored before
 * 2026-12-07 could be sent a turn's document, so one answering a question with a document is never counted, whatever
 * its kind. Anything malformed is not general.
 */
function holdsNoDocument(row: TurnRow, answer: Record<string, unknown> | null): boolean {
  if (!answer || writtenFrom(answer)?.length) return false;
  const prev = row.prev_content;
  return row.prev_role === "user" && isObject(prev) && (prev.document ?? null) === null && (prev.reads ?? null) === null;
}

const turnOf = (row: TurnRow): ConversationContext["history"]["turns"][number] => {
  if (row.role === "user") return { role: "user", text: (row.content as UserMessageContent).text };
  const answer = generalAnswerOf(row);
  const from = writtenFrom(answer);
  return {
    role: "assistant",
    text: assistantText(row.content as AssistantMessageContent),
    ...(holdsNoDocument(row, answer) ? { general: true as const } : {}),
    ...(from ? { writtenFrom: from } : {}),
    ...checkedOf(row.content),
  };
};

/** The most check lines a turn carries, and the longest one. */
const CHECKED_MAX = 8;
const CHECKED_LINE_MAX = 320;

/**
 * What Spector's own checks found on a stored answer, for the next question: each citation that didn't verify, with
 * the word the member saw and the reason, then how many did. Without it the chat can't say which of its own cases
 * failed, or fix it when asked to. Nothing when the answer cited nothing or isn't settled.
 */
function checkedOf(content: unknown): { checked?: string[] } {
  if (!isObject(content) || !Array.isArray(content.sources)) return {};
  const found: { rank: number; line: string }[] = [];
  let verified = 0;
  let unchecked = 0;
  // Each citation once, by its own id: the same case cited for two points is checked twice and can fail once.
  const seen = new Set<string>();
  for (const e of content.sources as unknown[]) {
    if (!isObject(e) || (e.type !== "source" && e.type !== "mention") || !isObject(e.citation)) continue;
    const c = e.citation as unknown as CitationView;
    if (typeof c.rawText !== "string" || !isObject(c.checks)) continue;
    const key = typeof c.id === "string" && c.id !== "" ? c.id : c.rawText;
    if (seen.has(key)) continue;
    seen.add(key);
    const word = citationStatusWord(c);
    if (word === null) continue;
    if (word === "Verified") verified++;
    else if (word === "Unchecked") unchecked++;
    else {
      // The check that failed; for a citation to review, the one that neither passed nor had nothing to look at.
      const views = CHECK_KINDS.map((k) => c.checks[k]).filter((v): v is NonNullable<typeof v> => isObject(v));
      const decided = views.find((v) => v.outcome === "fail") ?? views.find((v) => v.outcome !== "pass" && v.outcome !== "not_applicable");
      const reason = typeof decided?.reason === "string" ? decided.reason.replace(/\s+/g, " ").trim() : "";
      const line = `${c.rawText.replace(/\s+/g, " ").trim()}: ${word}${reason ? `. ${reason}` : ""}`.slice(0, CHECKED_LINE_MAX);
      if (!found.some((f) => f.line === line)) found.push({ rank: word === "Not found" ? 0 : word === "Mismatch" ? 1 : 2, line });
    }
  }
  if (found.length === 0 && verified === 0 && unchecked === 0) return {};
  // Worst first, so the cap never hides a case that doesn't exist behind ones to review.
  const lines = found.sort((a, b) => a.rank - b.rank).map((f) => f.line);
  const shown = lines.slice(0, CHECKED_MAX);
  if (lines.length > shown.length) shown.push(`${lines.length - shown.length} more did not verify.`);
  if (unchecked > 0) shown.push(`${unchecked} could not be checked.`);
  if (verified > 0) shown.push(`${verified} ${found.length + unchecked > 0 ? "other " : ""}${verified === 1 ? "citation" : "citations"} verified.`);
  return { checked: shown };
}

/** Turns to fold into a conversation's summary: the summary so far, the turns, and the last one's time. */
export interface SummaryDue {
  previous: string | null;
  turns: { role: "user" | "assistant"; text: string }[];
  /** The last summarized message's time, as the database wrote it; pass it back to `saveSummary`. */
  through: string;
  /** The summary_through this was read at, so two writers never both save. */
  readAt: string | null;
}

/**
 * The turns to summarize, or null when none are due: once the stored turns after `summary_through` pass
 * SUMMARIZE_AFTER_CHARS characters, all but the last six. Null too when the member can't read the chat.
 */
export async function summaryDue(db: SpectorDb, m: Actor, conversationId: string): Promise<SummaryDue | null> {
  if (!isUuid(conversationId)) return null;
  return db.asMember(m.userId, async (q) => {
    const conv = (
      await q.query<{ summary: string | null; through: string | null }>(
        `select summary, summary_through::text as through from public.conversations where id = $1 and workspace_id = $2`,
        [conversationId, m.firmId],
      )
    ).rows[0];
    if (!conv) return null;
    const rows = (
      await q.query<{ role: "user" | "assistant"; content: MessageContent; at: string }>(
        `select role::text as role, content, created_at::text as at from public.messages
         where conversation_id = $1 and ${TURN_FILTER} and ($2::timestamptz is null or created_at > $2::timestamptz)
         order by created_at, id`,
        [conversationId, conv.through],
      )
    ).rows;
    const turns = rows.map((r) => ({ ...turnOf(r), at: r.at })).filter((t) => t.text !== "");
    const chars = turns.reduce((n, t) => n + t.text.length, 0);
    if (chars <= SUMMARIZE_AFTER_CHARS || turns.length <= CONTEXT_HISTORY_TURNS) return null;
    const older = turns.slice(0, -CONTEXT_HISTORY_TURNS);
    return { previous: conv.summary, turns: older.map(({ role, text }) => ({ role, text })), through: older.at(-1)!.at, readAt: conv.through };
  });
}

/** Saves a summary made from `summaryDue`. False when the chat is gone, unreadable or summarized meanwhile. */
export async function saveSummary(db: SpectorDb, m: Actor, conversationId: string, due: SummaryDue, summary: string): Promise<boolean> {
  if (!isUuid(conversationId) || summary.trim() === "") return false;
  const r = await db.asMember(m.userId, (q) =>
    q.query(
      `update public.conversations set summary = $3, summary_through = $4::timestamptz
       where id = $1 and workspace_id = $2 and summary_through is not distinct from $5::timestamptz`,
      [conversationId, m.firmId, summary.trim(), due.through, due.readAt],
    ),
  );
  return (r.affectedRows ?? 0) > 0;
}

/** An assistant reply as plain text: a general answer's text; the bottom line, the reasons, the next step; or the question asked back. */
export function assistantText(c: AssistantMessageContent): string {
  switch (c.kind) {
    case "answer": {
      const a: unknown = c.answer;
      if (!isObject(a)) return "";
      // A general answer is its text; a fixed-order one, its parts.
      if ("kind" in a) return typeof a.text === "string" ? a.text.trim() : "";
      const why = Array.isArray(a.why) ? a.why : [];
      return [a.bottomLine, ...why.map((w: unknown) => (isObject(w) && typeof w.point === "string" ? `- ${w.point}` : "")), a.nextStep]
        .map((s) => (typeof s === "string" ? s.trim() : ""))
        .filter((s) => s !== "")
        .join("\n");
    }
    case "clarify":
      return c.question;
    case "error":
      return "";
  }
}
