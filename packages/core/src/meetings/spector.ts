import type { RecordLink } from "../ai-records";
import type { DocJSON } from "../docs/build";
import { passagesOf, type DocPassage, type PassageLink } from "../docs/passages";
import { TEXT_BLOCK_TYPES } from "../docs/text";

/*
 * What Spector reads of a meeting's typed notes, and what it says of them (M7, AI from the typed notes): points, each
 * resting on lines of the notes, or on what the firm has on file. The server makes them
 * (packages/brain/src/features/meetings), and only the person who asked sees them.
 */

/** Whose a shared note is, for the person asking. A private note is never given, their own included. */
export type NoteOf = "mine" | "team";

/** A note as Spector is given it. */
export interface GivenNote {
  id: string;
  of: NoteOf;
  by: string;
  lines: NoteLine[];
}

/** A line of a note, at its place among the note's own lines. */
export interface NoteLine extends DocPassage {
  /** Its box is ticked. */
  done?: true;
  /** All of it is crossed out. */
  crossed?: true;
  /** What's left of it, when only some of its words are crossed out: those no longer stand. */
  stands?: string;
}

const struck = (n: DocJSON): boolean => n.marks?.some((m) => m.type === "strike") ?? false;
const crossedOut = (block: DocJSON): boolean => {
  const words = (block.content ?? []).filter((n) => n.text?.trim());
  return words.length > 0 && words.every(struck);
};
/** The same blocks, without the words crossed out in a line that has others. */
const standing = (node: DocJSON): DocJSON =>
  node.content ? { ...node, content: TEXT_BLOCK_TYPES.has(node.type ?? "") ? (crossedOut(node) ? node.content : node.content.filter((n) => !struck(n))) : node.content.map(standing) } : node;

/** Which of a note's text blocks are ticked off, or crossed out, by their place among them. */
function settledBlocks(content: DocJSON): Map<number, Pick<NoteLine, "done" | "crossed">> {
  const out = new Map<number, Pick<NoteLine, "done" | "crossed">>();
  let index = 0;
  const walk = (node: DocJSON, done: boolean): void => {
    if (TEXT_BLOCK_TYPES.has(node.type ?? "")) {
      const at = index++;
      if (done || crossedOut(node)) out.set(at, { ...(done ? { done: true } : {}), ...(crossedOut(node) ? { crossed: true } : {}) });
      return;
    }
    const ticked = node.type === "taskItem" ? node.attrs?.checked === true : done;
    for (const child of node.content ?? []) walk(child, ticked);
  };
  walk(content, false);
  return out;
}

/** A note's lines. `blocks` are the editor's, or those made of a note from before the notepad. */
export function noteLines(blocks: readonly object[]): NoteLine[] {
  const content: DocJSON = { type: "doc", content: blocks as DocJSON[] };
  const settled = settledBlocks(content);
  const left = new Map(passagesOf(standing(content)).map((p) => [p.index, p.text.replace(/\s+/g, " ").trim()]));
  return passagesOf(content).map((p) => {
    const stands = left.get(p.index) ?? "";
    return { ...p, ...settled.get(p.index), ...(stands === p.text.replace(/\s+/g, " ").trim() ? {} : { stands }) };
  });
}

/** The longest question asked of a meeting, and how much of what was asked before goes with it. */
export const MEETING_ASK_MAX = 2_000;
export const MEETING_EARLIER = 4;
export const MEETING_EARLIER_ANSWER_MAX = 4_000;
/** The most of a meeting's notes read at once, in characters of the prompt. */
export const MEETING_READ_MAX = 300_000;

/** A line something said rests on: enough to go to it, and to say whose it is. */
export interface NoteLink extends PassageLink {
  note: string;
  of: NoteOf;
  by: string;
}

/** In a summary: what was settled, what comes next, what is still open, and what else matters. */
export const MEETING_PARTS = ["decided", "next", "open", "said"] as const;
export type MeetingPart = (typeof MEETING_PARTS)[number];
export const MEETING_PART_TITLES: Record<MeetingPart, string> = { decided: "Decided", next: "Next steps", open: "Still open", said: "Also noted" };

export interface MeetingPoint {
  text: string;
  from: NoteLink[];
  /** It rests on when the meeting was, or who was in it, and not on a note. */
  details?: true;
  /** The firm's records it rests on, when it rests on any. */
  records?: RecordLink[];
  /** Figures and quotations in it that aren't in those lines and records: to check before relying on it. */
  unsure: string[];
  part?: MeetingPart;
}

export type MeetingReading =
  /** `dropped`: points left out because they named nothing they rest on. `full`: as many came back as are listed at once. */
  | { status: "answered"; points: MeetingPoint[]; dropped: number; full?: true }
  /** The notes don't say, and no record does, in what was read. */
  | { status: "not_noted" }
  /** An answer came back, and nothing in it pointed to a line or a record. */
  | { status: "unbacked" }
  /** Something is written, and there's nothing in it to sum up: a template's headings. */
  | { status: "nothing" }
  /** Nothing is written yet. */
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

export interface MeetingAsked {
  question: string;
  answer: string;
}

/** What the page is sent for a question or a summary. */
export interface MeetingAnswer {
  reading: MeetingReading;
  /**
   * Which of the person's notes it can be added to. One that was given the firm's records, or follows an answer that may
   * have been, isn't for the shared note: not everyone who opens the meeting may open each record.
   */
  keep: "matter" | "private";
  /** Whether any of the firm's records were read for it. */
  filed: boolean;
  /** What of them it went without, in sentences. */
  notRead: string[];
}

/** Who said no to AI use at this meeting, or took their yes back. With anyone here, Spector doesn't read its notes. */
export const refusedAi = <P extends { consent: { ai_use: { state: string } } }>(people: readonly P[]): P[] => people.filter((p) => ["refused", "withdrawn"].includes(p.consent.ai_use.state));

/** Why Spector isn't reading a meeting's notes, by the names of those who said no when they're known. */
export const refusedCopy = (names: readonly string[]): string =>
  `${names.length ? new Intl.ListFormat("en").format(names) : "Someone"} said no to AI use in this meeting, so Spector doesn't read its notes. It's under Consent on this page.`;

/** The points of an answer, a summary's under what they are. */
export function inMeetingParts(points: readonly MeetingPoint[]): { part: MeetingPart | null; points: MeetingPoint[] }[] {
  if (!points.some((p) => p.part)) return [{ part: null, points: [...points] }];
  return MEETING_PARTS.map((part) => ({ part, points: points.filter((p) => (p.part ?? "said") === part) })).filter((x) => x.points.length);
}

/** Over what's added to a note, so that whoever reads it knows who wrote it. */
export const SUMMARY_HEADING = "Summary by Spector";
const ANSWER_HEADING = "Answer from Spector";

/** What Spector said, as blocks for the end of a note. `question` is null for a summary. */
export function answerBlocks(points: readonly MeetingPoint[], question: string | null): object[] {
  const text = (s: string) => [{ type: "text", text: s }];
  const heading = (level: number, s: string) => ({ type: "heading", attrs: { level }, content: text(s) });
  return [
    heading(2, question === null ? SUMMARY_HEADING : ANSWER_HEADING),
    ...(question === null ? [] : [{ type: "paragraph", content: text(question.replace(/\s+/g, " ").trim()) }]),
    ...inMeetingParts(points).flatMap(({ part, points: its }) => [
      ...(part ? [heading(3, MEETING_PART_TITLES[part])] : []),
      { type: "bulletList", content: its.map((p) => ({ type: "listItem", content: [{ type: "paragraph", content: text(p.text) }] })) },
    ]),
  ];
}

/** Something to do that the notes say, as it's found in them. */
export interface NotedTask {
  /** "Send the delivery receipts". */
  text: string;
  /** The lines it rests on. The first is the one a task is made from. */
  from: NoteLink[];
  unsure: string[];
  /** The words a task is made from: that line, or this task's part of it when the line holds more than one, or is too long. */
  words: string;
  /** Who has it, as the notes name them. */
  who: string | null;
  /** The words that say when, as they were typed: "by Friday". */
  when: string | null;
  /** The firm's to do, or something the client said they would do. */
  whose: "firm" | "client";
}

/** One of them as it's offered. It's a task only when a person makes it one. */
export interface ProposedTask extends Omit<NotedTask, "when"> {
  /** The one member of the firm by that name. */
  owner: { id: string; name: string } | null;
  /** `day` is what the words come to, counted from the meeting's day. Null when they aren't one day ("soon"). */
  due: { words: string; day: string | null } | null;
}

export type MeetingTasks =
  /** No items when there's nothing left to do. `dropped`: left out because they named no line. `full`: as many came back as are listed at once. */
  { status: "found"; items: ProposedTask[]; dropped: number; full?: true } | { status: "empty" } | { status: "too_long" } | { status: "refused" };

/** The most tasks found at once. */
export const MEETING_TASKS_MAX = 12;
/** The most words of a note a task is made from, in characters: a line or two. */
export const TASK_WORDS_MAX = 1_000;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const SMALL_WORDS = new Set(["the", "and", "for", "our", "their", "with"]);
const telling = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !SMALL_WORDS.has(w)));
/** Whether two titles are of one thing to do: every telling word of the shorter is in the other. */
const sameDeed = (a: string, b: string): boolean => {
  const [short, long] = [telling(a), telling(b)].toSorted((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return short.size > 0 && [...short].every((w) => long.has(w));
};

/**
 * The task a found one already is, among those made from the meeting's notes: made from the same words, or from a part
 * of its line when it's the same thing to do. `near` is one made from its line that may be another thing to do, when
 * nothing else was found in the line to say whose it is.
 */
export function taskMadeOf<T extends { title: string; fromText: string }>(item: Pick<NotedTask, "text" | "words" | "from">, tasks: readonly T[], alone: boolean): { made: T | null; near: T | null } {
  const [words, line] = [oneLine(item.words), oneLine(item.from[0]?.text ?? item.words)];
  const inLine = tasks.filter((t) => oneLine(t.fromText) && line.includes(oneLine(t.fromText)));
  const made = tasks.find((t) => oneLine(t.fromText) === words) ?? inLine.find((t) => sameDeed(t.title, item.text)) ?? null;
  return { made, near: made || !alone ? null : (inLine[0] ?? null) };
}

/** A draft of the recap for the meeting's client, from the shared notes alone. Nothing is sent: a person reads it first. */
export type RecapDraft =
  | {
      status: "drafted";
      text: string;
      /** Figures and quotations in it that aren't in the lines it rests on. */
      unsure: string[];
      /** Lines kept out of it because they read as the firm's own: strategy, advice, what's said among colleagues. */
      leftOut: string[];
      /** Paragraphs taken out: they named no line, or rested on one kept out. */
      dropped: number;
      /** It's as long as a draft gets, so the notes may say more. */
      full?: true;
    }
  /** Nothing in the notes is for the client. */
  | { status: "nothing"; leftOut: string[] }
  /** Something was written, and none of it pointed to a line. */
  | { status: "unbacked" }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };
