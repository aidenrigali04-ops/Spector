import type { Shelves } from "@/components/site/cites/books";
import { appsIn } from "./apps";
import { casesIn } from "./cases";
import { chipOf, OBJ, type Sentence, type SmartChip } from "./chips";
import { dateLabel, datesIn, type Now } from "./dates";
import type { FunctionId } from "./functions";
import { documentsIn, namesIn, type About, type NameEntry, type NameFound, type Names } from "./names";
import { isCapitalized } from "./words";

/*
 * Reads the sentence and says which of its words are chips. The longest reading wins, a word still being typed is left
 * alone, and a chip made from words takes in what is typed after it when the two are one thing: "Friday", then "at 10".
 */

export interface View {
  names: Names;
  now: Now;
  fn: FunctionId;
  connected: readonly string[];
  /** The books citations are read against, once they're loaded. */
  shelves: Shelves | null;
  /** The caret's place in the sentence, or -1 when it isn't in the box. */
  caret: number;
  /** The person paused. */
  settled: boolean;
  about: About;
  /** Words the person has said are only words (lower case). */
  dismissed: ReadonlySet<string>;
}

export interface Found {
  /** Places in the sentence, a chip counting as one. */
  from: number;
  to: number;
  chip: SmartChip;
  /** How many other things the same words could mean. */
  others: number;
}

export const chipFor = (e: NameEntry, raw = ""): SmartChip => chipOf({ kind: e.kind, id: e.id, label: e.name, raw });
export const dateChip = (date: string, time: string | null, today: string, raw = ""): SmartChip => chipOf({ kind: "date", label: dateLabel(date, time, today), date, time, raw });

/** Functions that plan or tell: there a day alone means a date. */
const PLANS: ReadonlySet<FunctionId> = new Set(["event", "message", "invoice", "debrief"]);

/** Where the text says what the person has said is only words. Nothing inside them is a name either: "Okafor" of "Dana Okafor". */
function leftAlone(text: string, dismissed: ReadonlySet<string>): { from: number; to: number }[] {
  if (dismissed.size === 0) return [];
  const lower = text.toLowerCase();
  const spans: { from: number; to: number }[] = [];
  for (const words of dismissed) {
    for (let at = words ? lower.indexOf(words) : -1; at >= 0; at = lower.indexOf(words, at + 1)) spans.push({ from: text[at - 1] === "@" ? at - 1 : at, to: at + words.length });
  }
  return spans;
}

/** One stretch of the sentence with no chip in it, or with one opened back into its words. */
function readWords(text: string, v: View): Found[] {
  const alone = leftAlone(text, v.dismissed);
  const r = { caret: v.caret, settled: v.settled, about: v.about, dismissed: v.dismissed };
  const raw = (f: { from: number; to: number }) => text.slice(f.from, f.to);
  const named = (f: NameFound, rank: number) => ({ from: f.from, to: f.to, chip: chipFor(f.entry, raw(f)), others: f.others, rank });
  const all = [
    ...casesIn(text, v.shelves, r).map((f) => ({ from: f.from, to: f.to, chip: chipOf({ kind: "case", label: f.label, raw: raw(f) }), others: 0, rank: 0 })),
    ...documentsIn(text, v.names, r).map((f) => named(f, 1)),
    ...namesIn(text, v.names, r).map((f) => named(f, 2)),
    ...datesIn(text, { ...r, now: v.now, plans: PLANS.has(v.fn) }).map((f) => ({ from: f.from, to: f.to, chip: dateChip(f.date, f.time, v.now.date, raw(f)), others: 0, rank: 3 })),
    ...appsIn(text, { ...r, message: v.fn === "message", connected: v.connected }).map((f) => ({ from: f.from, to: f.to, chip: chipOf({ kind: "app", id: f.id, label: f.label, raw: raw(f) }), others: 0, rank: 4 })),
  ]
    .filter((f) => !alone.some((w) => f.from >= w.from && f.to <= w.to))
    .sort((a, b) => b.to - b.from - (a.to - a.from) || a.rank - b.rank);
  const kept: Found[] = [];
  for (const { from, to, chip, others } of all) if (kept.every((k) => to <= k.from || from >= k.to)) kept.push({ from, to, chip, others });
  return kept;
}

/** Every chip the sentence should gain, left to right. A chip that takes in the words after it replaces the one there. */
export function recognize(s: Sentence, v: View): Found[] {
  const found = readWords(s.scan, v).filter((f) => !s.scan.slice(f.from, f.to).includes(OBJ));
  // "[Bellhaven] contract dispute": the chip and what follows it are the matter's name.
  for (const { at, chip } of s.chips) {
    if (!chip.raw || !/^[ ,&]/.test(s.scan.slice(at + 1))) continue;
    const end = s.scan.indexOf(OBJ, at + 1);
    const rest = s.scan.slice(at + 1, end < 0 ? undefined : end);
    const shift = chip.raw.length - 1;
    const opened = readWords(s.scan.slice(0, at).replaceAll(OBJ, " ") + chip.raw + rest, { ...v, caret: v.caret > at ? v.caret + shift : -1 });
    const longer = opened.find((f) => f.from <= at && f.to > at + chip.raw.length && f.from >= s.scan.lastIndexOf(OBJ, at - 1) + 1);
    if (longer && (longer.chip.id !== chip.id || longer.chip.label !== chip.label)) found.push({ ...longer, to: longer.to - shift });
  }
  const sure: Found[] = [];
  for (const f of found.sort((a, b) => b.to - b.from - (a.to - a.from))) if (sure.every((k) => f.to <= k.from || f.from >= k.to)) sure.push(f);
  return sure.sort((a, b) => a.from - b.from);
}

/**
 * Chips made from words that turned out to be someone else's: "[Dana Okafor] Whitlock", "[Bellhaven] Airlines". Only the
 * words after the chip the caret has just left, and only once a second word with a capital follows it.
 */
export function strangers(s: Sentence, v: View): number[] {
  return s.chips.flatMap(({ at, chip }) => {
    if (!chip.raw || !["person", "client"].includes(chip.kind)) return [];
    const next = /^ ([\p{L}'’-]+)/u.exec(s.scan.slice(at + 1))?.[1];
    if (!next || !isCapitalized(next) || v.caret !== at + 2 + next.length) return [];
    const alone = namesIn(chip.raw, v.names, { caret: -1, settled: true, about: v.about, dismissed: new Set() });
    const both = namesIn(`${chip.raw} ${next}`, v.names, { caret: -1, settled: true, about: v.about, dismissed: new Set() });
    return alone.length > 0 && both.length === 0 ? [at] : [];
  });
}

export interface Reading {
  found: Found[];
  /** Places of chips to open back into their words. */
  strangers: number[];
}

/** Past this, only what is around the caret is read as it's typed: the rest was read when it was written. */
const WHOLE = 4000;
const BEHIND = 600;
const AHEAD = 200;

/** What the sentence should gain and give back, now. */
export function readSentence(s: Sentence, v: View): Reading {
  if (s.scan.length <= WHOLE || v.caret < 0) return { found: recognize(s, v), strangers: strangers(s, v) };
  const start = s.scan.lastIndexOf(" ", Math.max(0, v.caret - BEHIND)) + 1;
  const stop = s.scan.indexOf(" ", v.caret + AHEAD);
  const end = stop < 0 ? s.scan.length : stop;
  const near: Sentence = { scan: s.scan.slice(start, end), chips: s.chips.filter((c) => c.at >= start && c.at < end).map((c) => ({ ...c, at: c.at - start })) };
  const view = { ...v, caret: v.caret - start };
  return { found: recognize(near, view).map((f) => ({ ...f, from: f.from + start, to: f.to + start })), strangers: strangers(near, view).map((at) => at + start) };
}
