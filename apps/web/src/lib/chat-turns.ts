import { ChatAnswer, ChatFocus, isGeneralAnswer, RecallSource, RunMode, type RecordScope, type AnswerField, type ChangeProposal, type ChatEvent, type CheckResult, type CitationView, type FactProposal, type QuoteResult } from "@spector/core";
import { parseChatLine, STREAM_ERROR_COPY } from "./chat-stream-client";
import { sentWith, type SentWith } from "./smart/sent";

/**
 * A conversation as the browser shows it: one turn per question, each with the reply as far as it has
 * arrived. Built from the stream's events (`applyChatEvent`) or from stored messages after a reload
 * (`turnsFromMessages`). Pure and browser-safe.
 */

/** What a source's check said. Absent from `sources` until its event arrives ("Checking"). */
export interface SourceState {
  citation: CitationView | null;
  quote: QuoteResult | null;
  /** A record quote's support review; null when it couldn't finish. */
  support?: CheckResult | null;
}

export interface Mention {
  field: AnswerField;
  index: number | null;
  text: string;
  citation: CitationView;
}

export type Reply =
  /** Nothing yet (the question is on its way), or nothing to show (a `/remember`). */
  | { kind: "none" }
  | {
      kind: "answer";
      /** Empty while a general answer's text is still arriving (it is stored once complete). */
      messageId: string;
      /** A fixed-order answer, or a general one (its text grows with each `text_delta` until `answer` arrives). */
      answer: ChatAnswer;
      sources: Record<string, SourceState>;
      mentions: Mention[];
      textUnchecked: boolean;
      /** The checks are over: a source with no state now reads "Not finished". */
      final: boolean;
      /**
       * Over before every check ran: stored before its checks finished (the reader left), or a general answer
       * stopped or failed before `final` (shown with GENERAL_STOPPED_COPY, none of it counted as checked).
       */
      interrupted?: boolean;
    }
  | { kind: "clarify"; question: string }
  /** The question asked for a cite check: the thread offers to run one. */
  | { kind: "start_check" };

/** A question and its reply, with the names in it and the firm's documents it read (`SentWith`). */
export interface Turn extends SentWith {
  id: string;
  question: string;
  mode: RunMode;
  /** The document's name, when one was sent with the question. */
  document: string | null;
  reply: Reply;
  /** Set when the turn failed: shown under what arrived, with a way to try again. */
  error: string | null;
  /** Research or Strategy, when the question was sent as one. Stored with the question, so trying again after a reload runs it the same way. */
  focus?: ChatFocus;
  /** Facts Spector proposes under the answer, in a matter chat ("Add to the fact sheet?"). Never stored. */
  factProposals?: FactProposal[];
  /** Changes Spector proposes under the answer, each for the member to confirm. Never stored. */
  changeProposals?: ChangeProposal[];
  /** A reopened chat: a card offered a change under this reply, and is gone. Stored with the reply. */
  changeOffered?: true;
  /** Next prompts offered under the answer, sent as the next message with one click. Stored with the answer. */
  suggestions?: string[];
  /** Earlier work the answer uses (chat recall): the "Using:" chip above it. Stored with the answer. */
  recalled?: RecallSource;
  /** Which of the matter's record pages the answer could quote (phase D, slice 5). Stored with the answer. */
  recordScope?: RecordScope;
  /** The documents its text is being written from, for the label over it until the whole answer, which has them too, is here. */
  writtenFrom?: string[];
}

export const sourceKey = (item: "why" | "missing", index: number) => `${item}:${index}`;

export function newTurn(id: string, q: { text: string; mode: RunMode; document: string | null; chips?: unknown; reads?: unknown; writes?: unknown; focus?: unknown }): Turn {
  const focus = ChatFocus.safeParse(q.focus);
  return { id, question: q.text, mode: q.mode, document: q.document, reply: { kind: "none" }, error: null, ...(focus.success ? { focus: focus.data } : {}), ...sentWith(q) };
}

/** Citation ids are per answer; the Sources tab lists every answer's, so each is prefixed with its answer's id. */
const scoped = (messageId: string, c: CitationView): CitationView => ({ ...c, id: `${messageId}/${c.id}` });

export function applyChatEvent(turn: Turn, e: ChatEvent): Turn {
  const reply = turn.reply;
  switch (e.type) {
    case "routed":
      return e.writtenFrom ? { ...turn, writtenFrom: e.writtenFrom } : turn;
    case "recalled":
      return { ...turn, recalled: e.source };
    case "record_scope":
      return { ...turn, recordScope: e.scope };
    case "text_delta": {
      // A general answer as it is written: shown at once, labelled, replaced by the whole text on `answer`.
      const soFar = reply.kind === "answer" && reply.messageId === "" && isGeneralAnswer(reply.answer) && !e.reset ? reply.answer.text : "";
      return {
        ...turn,
        reply: {
          kind: "answer",
          messageId: "",
          answer: { kind: "general", text: soFar + e.text, general: true, citations: [], quotes: [], ...(turn.writtenFrom ? { writtenFrom: turn.writtenFrom } : {}) },
          sources: {},
          mentions: [],
          textUnchecked: false,
          final: false,
        },
      };
    }
    case "answer_draft": {
      // A fixed-order answer's bottom line as it is written: shown at once, replaced by the whole answer on `answer`.
      const soFar = reply.kind === "answer" && reply.messageId === "" && !isGeneralAnswer(reply.answer) && !e.reset ? reply.answer.bottomLine : "";
      return {
        ...turn,
        reply: {
          kind: "answer",
          messageId: "",
          answer: { bottomLine: soFar + e.text, why: [], missing: [], nextStep: "", notInRecord: false },
          sources: {},
          mentions: [],
          textUnchecked: false,
          final: false,
        },
      };
    }
    case "answer":
      return {
        ...turn,
        reply: { kind: "answer", messageId: e.messageId, answer: e.answer, sources: {}, mentions: [], textUnchecked: false, final: false },
      };
    case "source":
      if (reply.kind !== "answer") return turn;
      return {
        ...turn,
        reply: {
          ...reply,
          sources: {
            ...reply.sources,
            [sourceKey(e.item, e.index)]: {
              citation: e.citation ? scoped(reply.messageId, e.citation) : null,
              quote: e.quote,
              ...(e.support !== undefined ? { support: e.support } : {}),
            },
          },
        },
      };
    case "mention":
      if (reply.kind !== "answer") return turn;
      return {
        ...turn,
        reply: { ...reply, mentions: [...reply.mentions, { field: e.field, index: e.index, text: e.text, citation: scoped(reply.messageId, e.citation) }] },
      };
    case "text_unchecked":
      return reply.kind === "answer" ? { ...turn, reply: { ...reply, textUnchecked: true } } : turn;
    case "final":
      return reply.kind === "answer" ? { ...turn, reply: { ...reply, final: true } } : turn;
    case "clarify":
      return { ...turn, reply: { kind: "clarify", question: e.question } };
    case "start_check":
      return { ...turn, reply: { kind: "start_check" } };
    case "facts":
      return { ...turn, factProposals: e.proposals };
    case "changes":
      return { ...turn, changeProposals: e.proposals };
    case "suggestions":
      return { ...turn, suggestions: e.suggestions };
    case "error":
      // What arrived stays; the answer's checks are over. A general answer stopped before `final` (its text
      // still arriving, or its citations still being checked) is marked interrupted and unchecked: its text was
      // never fully checked (GENERAL_STOPPED_COPY).
      if (reply.kind !== "answer") return { ...turn, error: e.message };
      // A bottom line still being written (no `answer` yet) is cut off the same way: none of it was checked.
      if ((isGeneralAnswer(reply.answer) || reply.messageId === "") && !reply.final) {
        return { ...turn, reply: { ...reply, final: true, interrupted: true, textUnchecked: true }, error: e.message };
      }
      return { ...turn, reply: { ...reply, final: true }, error: e.message };
  }
}

/** A stored message as the chat page passes it (`@spector/db`'s `MessageRow`, minus the time). */
export type StoredMessage =
  | { id: string; role: "user"; content: { text: string; slash: string | null; mode: string; document: { name: string; sha256?: string } | null; chips?: unknown; reads?: unknown; writes?: unknown; focus?: unknown } }
  | {
      id: string;
      role: "assistant";
      content:
        /** `answer`: a fixed-order answer, or a general one (`kind: "general"`). */
        | { kind: "answer"; answer: unknown; sources: unknown[]; final: boolean; suggestions?: unknown; recalled?: unknown; recordScope?: unknown; changeOffered?: unknown }
        | { kind: "clarify"; question: string; changeOffered?: unknown }
        | { kind: "error"; message: string };
    };

/** The stored check results of an answer, read back through the stream's own schema; anything else is dropped. */
function storedEvents(sources: unknown[]): ChatEvent[] {
  return sources
    .map((s) => parseChatLine(JSON.stringify(s)))
    .filter((e): e is ChatEvent => e !== null && (e.type === "source" || e.type === "mention" || e.type === "text_unchecked"));
}

/** The thread on reload: each question with its stored reply. */
export function turnsFromMessages(messages: readonly StoredMessage[]): Turn[] {
  const turns: Turn[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      const mode = RunMode.safeParse(m.content.mode);
      turns.push(newTurn(m.id, { ...m.content, mode: mode.success ? mode.data : "quick", document: m.content.document?.name ?? null }));
      continue;
    }
    const last = turns.at(-1);
    if (!last) continue;
    const c = m.content;
    // A reply stored after an error on the same question is its retry: the error is over.
    // A later reply replaces the earlier one, so the earlier one's "Using:" chip goes with it.
    let turn: Turn = c.kind === "error" ? last : { ...last, error: null, recalled: undefined, recordScope: undefined, changeOffered: undefined };
    if (c.kind === "clarify") turn = applyChatEvent(turn, { type: "clarify", question: c.question });
    else if (c.kind === "error") turn = applyChatEvent(turn, { type: "error", message: c.message });
    else {
      const answer = ChatAnswer.safeParse(c.answer);
      if (!answer.success) {
        turn = { ...turn, error: STREAM_ERROR_COPY };
      } else {
        // The earlier work it used, read back through its schema; anything else is dropped.
        const recalled = c.recalled === undefined ? null : RecallSource.safeParse(c.recalled);
        if (recalled?.success) turn = applyChatEvent(turn, { type: "recalled", source: recalled.data });
        turn = applyChatEvent(turn, { type: "answer", messageId: m.id, answer: answer.data });
        const scope = c.recordScope === undefined ? null : parseChatLine(JSON.stringify({ type: "record_scope", scope: c.recordScope }));
        if (scope?.type === "record_scope") turn = applyChatEvent(turn, scope);
        for (const e of storedEvents(c.sources)) turn = applyChatEvent(turn, e);
        turn = applyChatEvent(turn, { type: "final", messageId: m.id });
        if (!c.final && turn.reply.kind === "answer") turn = { ...turn, reply: { ...turn.reply, interrupted: true } };
        // Stored next prompts, read back through the stream's own schema; anything else is dropped.
        const offered = c.suggestions === undefined ? null : parseChatLine(JSON.stringify({ type: "suggestions", suggestions: c.suggestions }));
        if (offered?.type === "suggestions" && offered.suggestions.length > 0) turn = applyChatEvent(turn, offered);
      }
    }
    if (c.kind !== "error" && c.changeOffered === true) turn = { ...turn, changeOffered: true };
    turns[turns.length - 1] = turn;
  }
  return turns;
}
