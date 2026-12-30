import { inItsWords, pagesSaid, TABLE_FILL_AT_ONCE, TABLE_FILL_DOCUMENTS_MAX, TABLE_FILL_QUESTIONS_MAX, unitLost, type TableAnswerType } from "@spector/core";
import { OFFLINE_COPY } from "@/components/ai/asking";
import type { ReviewSuggestion } from "@/server/review-tables/suggestions";

/*
 * Fill with Spector in a review table: what the route answers for one document, a press that goes through several, and
 * what the screen says of each. A suggestion is a reading of some pages, so nothing here says more than what was read.
 */

export type FillAnswer =
  /** `unchecked`: questions whose answer isn't on the page as it is now, so it was left out. */
  | { status: "read"; suggestions: ReviewSuggestion[]; unchecked: string[] }
  /** The record isn't read to its end, it has no text, or the model wouldn't. */
  | { status: "not_ready" | "no_text" | "refused" };

/** One document's questions, as a press asks them. */
export interface DocumentAsk {
  row: string;
  columns: string[];
  /** One cell asked for on purpose, whatever came of it before. */
  again?: boolean;
}

/** What came of one cell, when it has no suggestion to show for it. */
export type LeftOut = "unchecked" | "not_ready" | "no_text" | "refused" | "failed";
export const LEFT_OUT_COPY: Record<LeftOut, string> = {
  unchecked: "Spector's answer couldn't be checked against its page, so it was left out.",
  not_ready: "This document's pages haven't all been read into Records, so Spector can't look through it.",
  no_text: "This document has no text to read.",
  refused: "Spector couldn't answer this one.",
  failed: "Spector couldn't read this document. Ask again.",
};

/** A press: how far it is, and what it came to. */
export interface FillPress {
  documents: number;
  /** Documents gone through, whatever came of them; and those of them with something found or not found. */
  done: number;
  read: number;
  suggested: number;
  notFound: number;
  unchecked: number;
  /** Cells left alone: somebody dismissed or cleared what was suggested, has answered meanwhile, or is asking now. */
  decided: number;
  answered: number;
  asking: number;
  /** Documents nothing was read of, by why. */
  notRead: Record<Exclude<LeftOut, "unchecked">, number>;
  /** Why it ended before its last document: the server's words, or that it was stopped. */
  ended: string | null;
}
export const newPress = (documents: number, decided = 0): FillPress => ({
  documents,
  done: 0,
  read: 0,
  suggested: 0,
  notFound: 0,
  unchecked: 0,
  decided,
  answered: 0,
  asking: 0,
  notRead: { not_ready: 0, no_text: 0, refused: 0, failed: 0 },
  ended: null,
});

export const STOPPED = "Stopped.";
/** Another document would be answered the same: signed out, taken away, over a limit, or not available. */
const FOR_ALL = new Set([401, 403, 404, 409, 429, 503]);
/** This many failures, and it's Spector rather than the documents. */
const FAILURES_MAX = 3;

/**
 * Goes through the documents, two at a time, and tells of each as it's done, so what's been read stays when the rest
 * can't be. Ends when everything is read, when `signal` stops it, or when the next document would be refused too.
 */
export async function pressFill(
  tableId: string,
  asks: readonly DocumentAsk[],
  { signal, decided = 0, onDocument, onPress }: { signal: AbortSignal; decided?: number; onDocument: (ask: DocumentAsk, suggestions: ReviewSuggestion[], left: Map<string, LeftOut>) => void; onPress: (press: FillPress) => void },
): Promise<FillPress> {
  let press = newPress(asks.length, decided);
  let next = 0;
  const say = (change: Partial<FillPress>) => onPress((press = { ...press, ...change }));
  const end = (why: string) => press.ended === null && say({ ended: why });

  const readOne = async (ask: DocumentAsk) => {
    let answer: FillAnswer | null = null;
    let status = 0;
    let error: string | undefined;
    try {
      const res = await fetch(`/api/review-tables/${tableId}/fill`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ask), signal });
      const body = (await res.json().catch(() => null)) as (FillAnswer & { error?: string }) | null;
      status = res.status;
      error = body?.error;
      if (res.ok) answer = body;
    } catch {
      if (signal.aborted) return end(STOPPED);
    }
    if (signal.aborted && !answer) return end(STOPPED);
    if (!answer && (status === 0 || FOR_ALL.has(status))) return end(error ?? OFFLINE_COPY);
    const left = new Map<string, LeftOut>();
    if (answer?.status === "read") {
      for (const c of answer.unchecked) left.set(c, "unchecked");
      const settled = answer.suggestions.filter((s) => !s.reading);
      const of = (...statuses: ReviewSuggestion["status"][]) => settled.filter((s) => statuses.includes(s.status)).length;
      const [suggested, notFound, unchecked] = [of("suggested"), of("not_found"), answer.unchecked.length];
      say({
        done: press.done + 1,
        read: press.read + (suggested + notFound + unchecked ? 1 : 0),
        suggested: press.suggested + suggested,
        notFound: press.notFound + notFound,
        unchecked: press.unchecked + unchecked,
        decided: press.decided + of("dismissed", "cleared"),
        answered: press.answered + ask.columns.filter((c) => !left.has(c) && !answer.suggestions.some((s) => s.columnId === c)).length,
        asking: press.asking + (answer.suggestions.length - settled.length),
      });
      return onDocument(ask, answer.suggestions, left);
    }
    const why = answer?.status ?? "failed";
    for (const c of ask.columns) left.set(c, why);
    say({ done: press.done + 1, notRead: { ...press.notRead, [why]: press.notRead[why] + 1 } });
    onDocument(ask, [], left);
    if (press.notRead.failed >= FAILURES_MAX) end(error ?? OFFLINE_COPY);
  };
  const reader = async () => {
    while (press.ended === null && !signal.aborted && next < asks.length) await readOne(asks[next++]!);
  };
  await Promise.all(Array.from({ length: TABLE_FILL_AT_ONCE }, reader));
  if (signal.aborted && press.done < press.documents) end(STOPPED);
  return press;
}

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** What a press came to, a sentence for each thing a person would want to know. */
export function pressSaid(p: FillPress): string[] {
  const missed = p.documents - p.done;
  const found = [...(p.suggested ? [`${many(p.suggested, "suggestion")} to check`] : []), ...(p.notFound ? [`${p.notFound} not found`] : [])];
  return [
    ...(p.read ? [`Spector read ${many(p.read, "document")}${found.length ? `: ${found.join(", ")}` : ""}.`] : []),
    ...(p.unchecked ? [`${many(p.unchecked, "answer")} couldn't be checked against ${p.unchecked === 1 ? "its page" : "their pages"}, so ${p.unchecked === 1 ? "it was" : "they were"} left out.`] : []),
    ...(p.notRead.not_ready ? [`${many(p.notRead.not_ready, "document hasn't", "documents haven't")} been read into Records to the end.`] : []),
    ...(p.notRead.no_text ? [`${many(p.notRead.no_text, "document has", "documents have")} no text to read.`] : []),
    ...(p.notRead.refused + p.notRead.failed ? [`${many(p.notRead.refused + p.notRead.failed, "document")} couldn't be read.`] : []),
    ...(p.answered ? [`${many(p.answered, "cell was", "cells were")} answered meanwhile.`] : []),
    ...(p.asking ? [`${many(p.asking, "document is", "documents are")} being read for somebody else now.`] : []),
    ...(p.decided
      ? [`${many(p.decided, "cell was", "cells were")} left as ${p.decided === 1 ? "it is" : "they are"}, because a suggestion there was dismissed or its answer cleared. You can ask again from the cell.`]
      : []),
    ...(p.ended ? [missed ? `${p.ended} ${many(missed, "document wasn't", "documents weren't")} read.` : p.ended] : []),
  ];
}

/** What a press asks for: a document at a time, with those of its questions that nobody has answered or decided on. */
export interface OpenCells {
  asks: DocumentAsk[];
  /** Cells left alone because a suggestion there was dismissed, or its answer cleared. */
  decided: number;
}

/**
 * The cells a press asks for, over these documents and questions. A document with more questions than one call takes
 * comes round again after the others, so a press never goes over the same document twice at once.
 */
export function openCells(
  documents: readonly { id: string; removed: boolean; excluded: unknown }[],
  questions: readonly { id: string }[],
  answered: (row: string, column: string) => boolean,
  suggestion: (row: string, column: string) => Pick<ReviewSuggestion, "status" | "outdated" | "reading"> | null,
): OpenCells {
  const rounds: DocumentAsk[][] = [];
  let decided = 0;
  for (const d of documents) {
    if (d.removed || d.excluded) continue;
    const open: string[] = [];
    for (const { id } of questions) {
      if (answered(d.id, id)) continue;
      const s = suggestion(d.id, id);
      if (!s || (!s.reading && (s.status === "asked" || s.outdated))) open.push(id);
      else if (s.status === "dismissed" || s.status === "cleared") decided++;
    }
    for (let i = 0; i * TABLE_FILL_QUESTIONS_MAX < open.length; i++)
      (rounds[i] ??= []).push({ row: d.id, columns: open.slice(i * TABLE_FILL_QUESTIONS_MAX, (i + 1) * TABLE_FILL_QUESTIONS_MAX) });
  }
  return { asks: rounds.flat(), decided };
}

/** How many of these one press reads: a few documents, and none of them twice, so that its second reading finds the first done. */
function pressSize(asks: readonly DocumentAsk[]): number {
  const again = asks.findIndex((a, i) => asks.findIndex((b) => b.row === a.row) !== i);
  return Math.min(TABLE_FILL_DOCUMENTS_MAX, again < 0 ? asks.length : again);
}

/** What one press reads of what there is to ask, and what's left for the next. */
export function pressOf(asks: readonly DocumentAsk[]): { now: DocumentAsk[]; rest: DocumentAsk[] } {
  const most = pressSize(asks);
  return { now: asks.slice(0, most), rest: asks.slice(most) };
}

/** What's left after a press, and the button that goes on with it. Null when nothing is. */
export function restSaid(now: readonly DocumentAsk[], rest: readonly DocumentAsk[]): { said: string; go: string } | null {
  if (!rest.length) return null;
  // Only more questions of the documents it has just read.
  if (rest.every((r) => now.some((n) => n.row === r.row))) return { said: `${many(rest.reduce((n, r) => n + r.columns.length, 0), "cell is", "cells are")} still to fill.`, go: "Go on" };
  const next = pressSize(rest);
  return { said: `${rest.length} more to read.`, go: next < rest.length ? `Read the next ${next}` : `Read the other ${rest.length}` };
}

const pages = (nos: readonly number[]) => `${nos.length === 1 ? "Page" : "Pages"} ${pagesSaid(nos)}`;

/** What wasn't found, and in which pages: never that the document doesn't say. */
export function notFoundSaid(s: Pick<ReviewSuggestion, "pagesRead" | "pagesPoor" | "pagesTotal">): string {
  const where = s.pagesTotal === 1 ? "in the one page Spector read" : `in the pages Spector read: ${pagesSaid(s.pagesRead)} of ${s.pagesTotal}`;
  return [`Not found ${where}.`, ...(s.pagesPoor.length ? [`${pages(s.pagesPoor)} couldn't be read well.`] : [])].join(" ");
}

/** What to know of a suggestion before accepting it. */
export function suggestionNotes({ question, answerType: type }: { question: string; answerType: TableAnswerType }, s: Pick<ReviewSuggestion, "answer" | "source" | "otherPages" | "pagesPoor" | "outdated">): string[] {
  if (!s.source || s.answer === null) return [];
  const unit = type === "number" ? unitLost(question, s.answer, s.source.quote) : null;
  const [own, others] = [s.otherPages.includes(s.source.pageNo), s.otherPages.filter((p) => p !== s.source!.pageNo)];
  return [
    ...(s.outdated ? ["This page's text changed after Spector read it."] : []),
    ...(inItsWords(type, s.answer, s.source.quote) ? [] : ["The passage doesn't say this in these words. Check it before you accept."]),
    ...(unit ? [`The page gives this ${unit === "percent" ? "as a percentage" : `in ${unit}s`}. A number answer doesn't keep the unit.`] : []),
    ...(s.pagesPoor.includes(s.source.pageNo) ? ["This page couldn't be read well."] : []),
    ...(own ? ["This page may also give another answer."] : []),
    ...(others.length ? [`${pages(others)} may answer it differently.`] : []),
  ];
}
