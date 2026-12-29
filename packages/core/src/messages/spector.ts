import type { RecordLink } from "../ai-records";
import { linkMarkup } from "./links";
import { pickedAt } from "./markup";
import { zonedParts } from "../crm/time";
import type { MessageRow, Typed } from "./types";
import { findWhen } from "./when";

/*
 * What Spector answers with when it's asked in a conversation (Slice 6): points, each resting on messages, or on what
 * the firm has on file. The server makes them (packages/brain/src/features/messages/read.ts), and only the person who
 * asked sees them.
 */

/** A message as Spector is given it: who said it, when on the reader's clock, and its words with its records by name. */
export interface SaidMessage {
  id: string;
  by: string;
  /** "Mon, Dec 28, 2:14 PM". */
  at: string;
  text: string;
  /** The names of the files on it. What's in them isn't read. */
  files?: string[];
  /** On a reply: the first message of its thread. */
  threadId?: string | null;
}

/** The longest question asked in a conversation. */
export const ASK_MAX = 2_000;
/** The most of a conversation read at once, from its newest message back: in messages, and in characters of the prompt. */
export const CONVERSATION_MESSAGES = 500;
export const CONVERSATION_READ_MAX = 200_000;
export const EARLIER_ASKED = 4;
export const EARLIER_ANSWER_MAX = 4_000;

/** A message an answer rests on: enough to go to it, and to say whose it is. */
export interface SaidLink {
  id: string;
  by: string;
  at: string;
  text: string;
  /** The conversation it's in, when an answer rests on more than one. */
  channelId?: string;
  where?: string;
}

/** In a thread's summary: what was settled, what is still open, and what else matters to both. */
export const SUMMARY_PARTS = ["decided", "open", "said"] as const;
export type SummaryPart = (typeof SUMMARY_PARTS)[number];
/** In what's new since someone was last there: what was asked of them, what was settled, and what else changed. */
export const CATCH_UP_PARTS = ["asked", "decided", "changed"] as const;
export type CatchUpPart = (typeof CATCH_UP_PARTS)[number];
export type PointPart = SummaryPart | CatchUpPart;

export interface SaidPoint {
  text: string;
  from: SaidLink[];
  /** The firm's records it rests on, when it rests on any. */
  records?: RecordLink[];
  /** Figures and quotations in it that aren't in those messages and records: to check before relying on it. */
  unsure: string[];
  part?: PointPart;
}

export type ConversationReading =
  /** `dropped`: points left out because they named nothing they rest on. `since`: when the oldest message read was said, when there are older ones it didn't read. */
  | { status: "answered"; points: SaidPoint[]; dropped: number; /** It has as many points as one holds: there may be more. */ full?: true; since: string | null }
  /** Nobody said it, and no record says it, in what was read. */
  | { status: "not_said"; since: string | null }
  /** An answer came back, and nothing in it pointed to a message or a record. */
  | { status: "unbacked" }
  | { status: "empty" }
  | { status: "refused" };

export interface EarlierAsked {
  question: string;
  answer: string;
  /** It wasn't to share, and nor is an answer that follows it. */
  kept?: true;
}

/** What was read for an answer, by when: a message changed after `to` isn't what Spector read. */
export interface ConversationSpan {
  from: string | null;
  to: string;
}

export interface SpectorAnswer {
  reading: ConversationReading;
  read: ConversationSpan;
  /** Whether it may be posted to the conversation: not when it was given the firm's records, or names one that some people there may not open. */
  share: boolean;
  /** Whether any of the firm's records were read for it. */
  filed: boolean;
  /** What of them it went without, in sentences. */
  notRead: string[];
}

/** Its name after an @, which asks it. */
export const SPECTOR_NAME = "Spector";

/**
 * What a message that begins with @Spector asks it: "" when nothing's been asked yet. Null for any other message, and
 * for one to a colleague whose name begins the same way.
 */
export function askedOf({ text, mentions }: Typed): string | null {
  const to = /^\s*@spector(?![\p{L}\p{N}])[\s,:]*/iu.exec(text);
  return !to || pickedAt(text.trimStart().slice(1), mentions) ? null : text.slice(to[0].length).trim();
}

/** In the order they're read. */
const PARTS: readonly PointPart[] = ["asked", "decided", "open", "changed", "said"];
export const PART_TITLES: Record<PointPart, string> = { asked: "Asked of you", decided: "Decided", open: "Still open", changed: "What changed", said: "Also said" };

/** Words that notify no one: "@channel" in them is somebody's word for it, and not a call. */
export const noCall = (s: string) => s.replace(/@(?=(here|channel)\b)/g, "@\u2060");
/** The same, on one line. */
const quiet = (s: string) => noCall(s.replace(/\s+/g, " ").trim());

/** Before the figures and quotations of a point that aren't in what it rests on. */
export const checkAgainst = (p: Pick<SaidPoint, "records">): string => `Check against ${p.records?.length ? "where it comes from" : "the messages"}`;

/** The points of an answer, a summary's under what they are. */
export function inParts(points: readonly SaidPoint[]): { part: PointPart | null; points: SaidPoint[] }[] {
  if (!points.some((p) => p.part)) return [{ part: null, points: [...points] }];
  return PARTS.map((part) => ({ part, points: points.filter((p) => (p.part ?? "said") === part) })).filter((x) => x.points.length);
}

/**
 * An answer as a message: it says the words are Spector's, and each point leads to the messages it rests on. `question`
 * is null for a thread's summary. Without `address`, for the clipboard, each point says who said it and when. A point
 * from the firm's records says which: only the clipboard has those, for such an answer isn't posted.
 */
export function answerMessage(points: readonly SaidPoint[], question: string | null, address?: (messageId: string) => string): string {
  const line = (p: SaidPoint) => {
    const from = p.from.map((m) => {
      const who = `${m.by}, ${m.at}`;
      return (address && linkMarkup(who, address(m.id))) ?? who;
    });
    const filed = (p.records ?? []).map((r) => r.title);
    return `- ${quiet(p.text)} (${[...from, ...filed].join("; ")})${p.unsure.length ? ` ${checkAgainst(p)}: ${quiet(p.unsure.join(", "))}.` : ""}`;
  };
  return [
    question === null ? "Spector\u2019s summary of this thread:" : `Spector\u2019s answer to \u201c${quiet(question)}\u201d:`,
    ...inParts(points).flatMap(({ part, points: some }) => [...(part ? [address ? `*${PART_TITLES[part]}*` : `${PART_TITLES[part]}:`] : []), ...some.map(line)]),
  ].join("\n");
}

/** What's new in one conversation. */
export interface CaughtUp {
  id: string;
  /** "#name". */
  where: string;
  /** None when nothing said there asks for them, settles or changes anything. */
  points: SaidPoint[];
  dropped: number;
  /** As in `ConversationReading`. */
  full?: true;
  /** How many of its new messages were read, the latest, and how many there are. */
  read: number;
  of: number;
}

/** What else is new and wasn't read, to say so. */
export interface LeftOut {
  /** Direct messages with something new: they're read only when Spector is asked inside them. */
  direct: number;
  /** Conversations about a client who declined AI use. */
  declined: number;
  /** In the others, messages that name one, with the replies to them. */
  messages: number;
  /** There are more conversations than one reading takes. */
  further: boolean;
}

/** `to`: the time it was read. A message changed after it isn't what Spector read. */
export type CatchUp = ({ status: "read"; places: CaughtUp[]; to: string } | { status: "nothing" } | { status: "refused" }) & { leftOut: LeftOut };

/** That messages naming a client who said no to AI use weren't read. Null when there were none. */
export const namesDeclined = (n: number): string | null =>
  n ? `${n === 1 ? "One message was" : `${n.toLocaleString("en-US")} messages were`} left out, because ${n === 1 ? "it names" : "they name"} a client who declined AI use.` : null;

/** Fewer new messages than this are quicker read than summed up. */
export const CATCH_UP_FROM = 6;

/** An answer from what a search found. */
export interface FoundAnswer {
  reading: ConversationReading;
  /** As in `ConversationSpan`. */
  to: string;
  /** How many of the messages found were read, the closest matches, and how many were found. */
  read: number;
  of: number;
  /** Of the closest matches: those in direct messages, and those about a client who declined AI use. */
  leftOut: { direct: number; declined: number };
}

/** Something to do that someone was asked for or promised, as it's found in the messages. */
export interface ToDo {
  /** "Send the amendment back at $13,900". */
  text: string;
  /** The messages it rests on. The first is the one a task is made from. */
  from: SaidLink[];
  unsure: string[];
  /** Who has it, as those messages name them. */
  owner: string | null;
  /** The words that say when, as they were said: "by Thursday". */
  when: string | null;
  /** The message that says them, the latest that does: they count from when it was said. */
  whenIn: string | null;
  /** A court, an agency or a rule sets its date: it's for the calendar, and a lawyer sets it. */
  deadline: boolean;
}

/** One of them as it's offered. It's a task only when a person makes it one. */
export interface ActionItem extends Omit<ToDo, "owner" | "when" | "whenIn"> {
  /** What a task's title starts as. Null when a message it rests on names a record that not everyone may open. */
  title: string | null;
  /** The one member of the firm by that name. */
  owner: { id: string; name: string } | null;
  /** `day` is what the words come to, counted from when they were said. Null when they aren't one day ("soon"). */
  due: { words: string; day: string | null } | null;
}

export type ActionItems = {
  read: ConversationSpan;
  /** Messages that weren't read, since they name a client who declined AI use. */
  leftOut: number;
} & (
  | {
      status: "found";
      /** None when there's nothing left to do. */
      items: ActionItem[];
      /** Left out because they named no message. */
      dropped: number;
      /** There are as many as are listed at once: there may be more. */
      full?: true;
      /** As in `ConversationReading`. */
      since: string | null;
      /** The messages they rest on. */
      messages: MessageRow[];
    }
  | { status: "empty" }
  | { status: "refused" }
);

/** A date without its year is the one gone by when it's no longer ago than this, in days. */
const JUST_GONE = 60;

/** The day that words said at `at` come to, on the firm's clocks: "by Thursday". Null when they don't say one. */
export function daySaid(words: string, at: string, timeZone: string): string | null {
  const said = new Date(at);
  const when = findWhen(words, said, timeZone);
  // Said after hours, "today" has passed and is still that day.
  if (when === "past") return /\b(today|tonight)\b/i.test(words) ? zonedParts(said, timeZone).date : null;
  if (!when || when === "unclear") return null;
  const day = zonedParts(new Date(when.at), timeZone).date;
  // "December 10" said on December 29, or that morning, is the one just gone and not next year's.
  const before = `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`;
  const gone = (said.getTime() - Date.parse(`${before}T00:00:00Z`)) / 86_400_000;
  return gone < JUST_GONE && !/\bin\s|\d{4}|\/\d+\//i.test(words) ? before : day;
}
