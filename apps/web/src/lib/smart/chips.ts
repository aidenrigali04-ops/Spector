/*
 * The chat box's chips (docs/phases/m0-chat-box.md): what one is, and the sentence they sit in. Pure and
 * browser-safe, like everything in lib/smart: the editor draws them, the server checks them again.
 */

export const SMART_KINDS = ["person", "client", "matter", "document", "chat", "date", "case", "app"] as const;
export type SmartKind = (typeof SMART_KINDS)[number];

export interface SmartChip {
  kind: SmartKind;
  /** The record's id; an app's id in the integrations list. Null for a date, a case, and "email" with no app connected. */
  id: string | null;
  /** What the chip says, and what the sentence reads in its place. */
  label: string;
  /** A date chip's day (YYYY-MM-DD), and its time (HH:MM) when one was given. */
  date: string | null;
  time: string | null;
  /** One part of a document, by its heading; null for the whole of it. */
  part: string | null;
  /** The words it was made from: Backspace gives them back. Empty for one picked from the @ list. */
  raw: string;
}

export const chipOf = (chip: Pick<SmartChip, "kind" | "label"> & Partial<SmartChip>): SmartChip => ({
  id: null,
  date: null,
  time: null,
  part: null,
  raw: "",
  ...chip,
});

/** A chip in the text the rules read: one character, so places in the text are places in the document. */
export const OBJ = "\uFFFC";

/** A stretch of the sentence, by its places in it. */
export interface Span {
  from: number;
  to: number;
}

/** The sentence as the rules read it: its text with `OBJ` for each chip and a line break between lines, and the chips by place. */
export interface Sentence {
  scan: string;
  chips: readonly { at: number; chip: SmartChip }[];
  /** Stretches pasted in that are longer than something said: most often a text to read, which asks for nothing itself (`quotedIn`). Left out when there are none. */
  pasted?: readonly Span[];
  /** Words the person has said are only words, in lower case. Left out when there are none. */
  plain?: readonly string[];
}

export const EMPTY_SENTENCE: Sentence = { scan: "", chips: [] };

/** The same words with the same chips: only the caret moved. */
export const sameSentence = (a: Sentence, b: Sentence): boolean => a === b || (a.scan === b.scan && JSON.stringify(a.chips) === JSON.stringify(b.chips));

/** What goes with the words is the same too: which of them were pasted, and which are only words. */
export const sameMarks = (a: Sentence, b: Sentence): boolean => JSON.stringify([a.pasted ?? [], a.plain ?? []]) === JSON.stringify([b.pasted ?? [], b.plain ?? []]);

/** One stretch of the sentence as a sentence of its own. */
export function partOfSentence(s: Sentence, from: number, to: number): Sentence {
  const pasted = (s.pasted ?? []).flatMap((p) => (p.to > from && p.from < to ? [{ from: Math.max(p.from, from) - from, to: Math.min(p.to, to) - from }] : []));
  return {
    scan: s.scan.slice(from, to),
    chips: s.chips.filter((c) => c.at >= from && c.at < to).map((c) => ({ ...c, at: c.at - from })),
    ...(pasted.length > 0 ? { pasted } : {}),
    ...(s.plain ? { plain: s.plain } : {}),
  };
}

/** The sentence without these stretches, a line break where each one was. */
export function sentenceWithout(s: Sentence, spans: readonly Span[]): Sentence {
  if (spans.length === 0) return s;
  let [scan, from] = ["", 0];
  const chips: { at: number; chip: SmartChip }[] = [];
  for (const span of [...[...spans].sort((a, b) => a.from - b.from), { from: s.scan.length, to: s.scan.length }]) {
    const kept = partOfSentence(s, from, span.from);
    chips.push(...kept.chips.map((c) => ({ ...c, at: c.at + scan.length })));
    scan += kept.scan;
    if (span.from < s.scan.length) scan += "\n";
    from = Math.max(from, span.to);
  }
  return { scan, chips };
}

/** Plain words with what was found in them, in their order, made chips. */
export function chipped(words: string, found: readonly (Span & { chip: Parameters<typeof chipOf>[0] })[]): Sentence {
  let [scan, from] = ["", 0];
  const chips: { at: number; chip: SmartChip }[] = [];
  for (const f of found) {
    scan += words.slice(from, f.from);
    chips.push({ at: scan.length, chip: chipOf(f.chip) });
    scan += OBJ;
    from = f.to;
  }
  return { scan: scan + words.slice(from), chips };
}

/** What the sentence says, a chip reading as its label. */
export function flatText(s: Sentence): string {
  let next = 0;
  return s.scan.replace(new RegExp(OBJ, "g"), () => s.chips[next++]?.chip.label ?? "");
}

/** The words it was written with: a chip reads as what it was made from. One picked from a list was never words. */
export function writtenText(s: Sentence): string {
  let next = 0;
  return s.scan.replace(new RegExp(OBJ, "g"), () => s.chips[next++]?.chip.raw || OBJ);
}

/** A chip and where it stands in the text it is sent with (`flatText`): how a sent message draws it again. */
export interface PlacedChip extends Omit<SmartChip, "raw"> {
  at: number;
}

/** The sentence's chips placed in `text`, its flat text once trimmed. */
export function placedChips(s: Sentence): PlacedChip[] {
  const flat = flatText(s);
  const lead = flat.length - flat.trimStart().length;
  let next = 0;
  let shift = 0;
  const placed: PlacedChip[] = [];
  for (let i = 0; i < s.scan.length; i++) {
    if (s.scan[i] !== OBJ) continue;
    const chip = s.chips[next++]?.chip;
    if (!chip) continue;
    const { kind, id, label, date, time, part } = chip;
    placed.push({ kind, id, label, date, time, part, at: i + shift - lead });
    shift += label.length - 1;
  }
  return placed;
}

/** The page a record has. A date, a case and an app have none here, and neither has a colleague (`SentChip.member`). */
export function pageOf(chip: { kind: SmartKind; id: string | null }): string | null {
  if (!chip.id) return null;
  switch (chip.kind) {
    case "person":
      return `/clients/people/${chip.id}`;
    case "client":
      return `/clients/${chip.id}`;
    case "matter":
      return `/matters/${chip.id}`;
    case "document":
      return `/docs/${chip.id}`;
    case "chat":
      return `/chats/${chip.id}`;
    default:
      return null;
  }
}

/** A sentence cut into text and chips, in order: how the box and a sent message are both drawn. */
export function piecesOf<C extends { at: number; label: string }>(text: string, chips: readonly C[]): (string | C)[] {
  const out: (string | C)[] = [];
  let from = 0;
  for (const chip of [...chips].sort((a, b) => a.at - b.at)) {
    // One that doesn't stand where it says (an edited or damaged message) is left as its words.
    if (chip.at < from || text.slice(chip.at, chip.at + chip.label.length) !== chip.label) continue;
    if (chip.at > from) out.push(text.slice(from, chip.at));
    out.push(chip);
    from = chip.at + chip.label.length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}
