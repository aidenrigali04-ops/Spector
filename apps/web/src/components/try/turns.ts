"use client";

import { useEffect, useState } from "react";
import type { CitationView } from "@spector/core";
import { sourceKey, type SourceState } from "@/lib/chat-turns";
import { recorded, sayTo, type CaseRead, type Recorded } from "./answers";
import { asTyped } from "./sentence";
import { current, newId, update } from "./store";
import type { Asked, Chat, Demo, Said, Turn } from "./types";

/*
 * The questions of a chat, and how each answer comes: Spector looks for a moment, answers, and then each source is
 * checked or each line of a letter is written, at about the pace the real one keeps.
 */

const CHATS_KEPT = 20;

const turnOf = (asked: Asked, d: Demo): Turn => ({ id: newId("turn"), ...asked, said: sayTo(asked, d), answered: false });

/** A new chat holding one question, at the top of the rail's list. A page's own question is read as if it had been typed. */
export function startChat(question: Asked | string): string {
  const asked = typeof question === "string" ? asTyped(question, current()) : question;
  const id = newId("chat");
  update((d) => ({ ...d, chats: [{ id, title: asked.question.slice(0, 80), turns: [turnOf(asked, d)] }, ...d.chats].slice(0, CHATS_KEPT) }));
  return id;
}

export const addTurn = (chat: string, asked: Asked) => update((d) => ({ ...d, chats: d.chats.map((c) => (c.id === chat ? { ...c, turns: [...c.turns, turnOf(asked, d)] } : c)) }));

const changeTurn = (chat: string, turn: string, change: Partial<Turn>) =>
  update((d) => ({ ...d, chats: d.chats.map((c) => (c.id === chat ? { ...c, turns: c.turns.map((t) => (t.id === turn ? { ...t, ...change } : t)) } : c)) }));

// ---------------------------------------------------------------------------------------------------------------------
// What an answer's sources come to

/** One source of a recorded answer: where it stands in the answer, and what checking it found. */
interface Checked {
  key: string;
  state: SourceState;
}

/** A case is known here by the answer that quotes it and its place there: "research/why:0". */
const caseId = (r: Recorded, key: string) => `${r.id}/${key}`;

const found = (id: string, { citation }: CaseRead): CitationView => {
  const pass = (reason: string) => ({ outcome: "pass" as const, reason });
  return {
    id,
    rawText: citation,
    badge: "verified",
    checks: { existence: pass("The case is in the book, on that page."), metadata: pass("The name, court and year match."), pin_cite: pass("The quote is on the page cited."), quote_fidelity: pass("The quote matches word for word.") },
  };
};

/** A recorded answer's sources, in the order they're checked. What comes from no document is said to, and not checked. */
export function checkedIn(r: Recorded): Checked[] {
  if (r.reply.form !== "answer") return [];
  const { answer, cases } = r.reply;
  const all = [...answer.why.map((w, i) => ({ key: sourceKey("why", i), source: w.source })), ...answer.missing.map((m, i) => ({ key: sourceKey("missing", i), source: m.source }))];
  return all.flatMap(({ key, source }): Checked[] => {
    if (source.kind === "document") return [{ key, state: { citation: null, quote: "exact" } }];
    const read = source.kind === "case" ? cases?.find((c) => c.citation === source.citation) : undefined;
    return read ? [{ key, state: { citation: found(caseId(r, key), read), quote: null } }] : [];
  });
}

/** The case behind a citation in an answer, with the words quoted from it. */
export function caseBehind(id: string): { read: CaseRead; quote: string } | null {
  const [from = "", key] = id.split("/");
  const reply = recorded(from)?.reply;
  if (reply?.form !== "answer") return null;
  const [list, at] = key?.split(":") ?? [];
  const source = (list === "why" ? reply.answer.why : reply.answer.missing)[Number(at)]?.source;
  if (source?.kind !== "case" || source.quote === null) return null;
  const read = reply.cases?.find((c) => c.citation === source.citation);
  return read ? { read, quote: source.quote } : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// The answer, as it comes

/** How long Spector looks before it answers, and how long it takes over each source and each piece of a letter. */
const LOOKS_MS = 1100;
const SOURCE_MS = 320;
const PIECE_MS = 55;
const PIECES = 32;

/** The last step of an answer. 0 is looking; at 1 it's there; each step after that settles one more source, or writes one more piece. */
function lastStep(said: Said, still: boolean): number {
  if (said.form === "text") return still ? 1 : PIECES;
  if (said.form === "check") return 1 + said.rows.length;
  const answer = said.form === "answer" ? recorded(said.id) : null;
  return 1 + (answer ? checkedIn(answer).length : 0);
}

/** How much of an answer is there, as `TurnView` draws it. */
export interface Progress {
  /** Nothing yet: Spector is looking. */
  looking: boolean;
  /** How many of its sources have been checked. */
  checked: number;
  /** How much of a letter is written, from 0 to 1. */
  written: number;
  /** All of it is there. */
  final: boolean;
}

const WHOLE: Progress = { looking: false, checked: Infinity, written: 1, final: true };
const progress = (step: number, last: number): Progress => (step >= last ? WHOLE : { looking: step === 0, checked: step - 1, written: step / last, final: false });

/** An answer that isn't being written now: all of it, or as much as there was when it was stopped. */
export const settled = ({ stopped, said }: Turn): Progress => (stopped === undefined ? WHOLE : progress(stopped, lastStep(said, false)));

/** Tells the chat's latest answer step by step, once. A reader who asked for less motion gets a letter whole. */
export function useWriting(chat: Chat): { now: Progress; busy: boolean; stop: () => void; again: () => void } {
  const turn = chat.turns.at(-1)!;
  // Drawn in the browser only (screen.tsx), so the reader's own setting is there to read.
  const [still] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [at, setAt] = useState<{ turn: string; step: number } | null>(null);
  const last = lastStep(turn.said, still);
  const step = at?.turn === turn.id ? at.step : turn.answered ? last : 0;
  const busy = step < last && turn.stopped === undefined;

  useEffect(() => {
    if (!busy) return;
    const wait = step === 0 ? LOOKS_MS : turn.said.form === "text" ? PIECE_MS : SOURCE_MS;
    const timer = setTimeout(() => {
      setAt({ turn: turn.id, step: step + 1 });
      // From its first word it counts as told: opened again, all of it is there.
      if (step === 0) changeTurn(chat.id, turn.id, { answered: true });
    }, wait);
    return () => clearTimeout(timer);
  }, [busy, step, chat.id, turn.id, turn.said]);

  return {
    now: busy ? progress(step, last) : settled(turn),
    busy,
    stop: () => changeTurn(chat.id, turn.id, { answered: true, stopped: step }),
    again: () => {
      setAt(null);
      changeTurn(chat.id, turn.id, { answered: false, stopped: undefined });
    },
  };
}
