import type { RecordLink } from "../ai-records";
import type { DocJSON } from "./build";
import { FOOTNOTE, footnoteText } from "./footnotes";
import { marked, sizeOf, standsFor, suggested, textBlocks } from "./lines";
import { MERGE_FIELD, MERGE_FIELDS, mergeFieldLabel, mergeFieldText } from "./merge-fields";
import { numberDocument } from "./numbering";
import { NEEDED } from "./write";

/*
 * Smart fill (Slice 8): the blanks a document has left, and what the firm's records have for them. A blank is a merge
 * field nothing filled, "[NEEDED: ...]", a placeholder in brackets ("[Date]", "[INSERT ADDRESS]") or a line to write on
 * ("$______"). One for somebody to sign, initial or date by hand is theirs, and is never filled. Agreements' blanks are
 * filled by the same rule (packages/brain/src/features/blanks.ts).
 */

export interface BlankPlace {
  /** Its paragraph's place among the document's text blocks, and where in it: a character is one position. */
  block: number;
  start: number;
  size: number;
  /** How it reads: "[Hourly rate]", "_____". */
  shows: string;
  /** The words on each side of it in its paragraph. */
  before: string;
  after: string;
}

export interface DocBlank {
  /** What it asks for, in its own words: "Hourly rate". Empty for a line: only the words around it say. */
  asks: string;
  /** A merge field's key. */
  key?: string;
  /** The heading it's under, with its number. */
  under?: string;
  /** Everywhere the same thing is asked for: one answer fills them all. */
  places: BlankPlace[];
}

export type BlankSkipped = "suggested" | "footnotes";
export interface DocBlanks {
  blanks: DocBlank[];
  /** How many are for whoever signs. */
  signing: number;
  /** Where there are blanks that weren't gone through. */
  skipped: BlankSkipped[];
}

/** The most blanks one Smart fill goes through, and the most values shown for one. */
export const BLANKS_MAX = 60;
export const BLANK_VALUES_MAX = 4;
/** The most letters one value has. */
export const BLANK_VALUE_CHARS = 300;
/** Letters kept on each side of a blank. */
export const BLANK_AROUND = 90;

export interface BlankValue {
  text: string;
  /** Where it's kept; null when it's the firm's own, or today's date. */
  from: RecordLink | null;
  /** Other records that say the same. */
  also: RecordLink[];
  /** What to know before it's used: "Disputed". */
  look?: string;
}
export interface FilledBlank extends DocBlank {
  /** One is the answer. More, and the records don't agree: the person picks. None: nothing on file says. */
  values: BlankValue[];
}

export type DocFill =
  | { status: "filled"; blanks: FilledBlank[]; signing: number; skipped: BlankSkipped[]; /** Blanks past the most it goes through. */ more: number; /** Why the records weren't gone through for those with no value. */ unread?: string }
  /** No blank in it but those for whoever signs. */
  | { status: "no_blanks"; signing: number; skipped: BlankSkipped[] }
  | { status: "refused" };

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** What's for whoever signs, by what a blank asks for or by the word before a line. */
const SIGNS = /\b(?:signatures?|signatory|signed|signs?|initials?|initialed|notary|notari[sz]ed|witness(?:ed)?|attest(?:ed)?|seal|consents?|access code)\b/i;
/** A line's whole label, in a signature block: "By:", "Its:", "Date:", "Name:". */
const SIGNS_HERE = /^(?:by|its|x|name|title|print(?:ed)? name|dated?|date signed|signature|signed|initials?|witness|attest|notary(?: public)?|authorized (?:signature|signatory))\s*:?\s*$/i;
/** "this ____ day of ______, 20__": the day it's signed. */
const THE_DAY = /\bthis\s+_*\s*(?:day\s+of\b)?|_\s*day\s+of\b/i;

/** Bracketed words that aren't a blank: an editor's note, a page's direction, an exhibit's name. */
const NOT_BLANK =
  /^(?:sic|emphasis|citations?|internal|quotations?|footnotes?|cleaned up|reserved|intentionally|deliberately|remainder|rest of|signature pages?|signatures? (?:on|follow|appear)|end of|continued|exhibit|schedule|annex|appendix|attachment|section|article|page|see|omitted|redacted|original|translation|draft|confidential|privileged|\d+(?:st|nd|rd|th)?)\b/i;
const ASKS = /^(?:(?:the|an?|your|our) )?(?:insert|enter|add|fill in|specify|describe|state|list|tbd|to be|date|name|amount|number|address|city|county|email|phone|title|rate|price|term|period|days?|months?|years?|●|•|\$)/i;

/** What a placeholder in brackets asks for; null when the brackets aren't one. */
function bracketAsks(inside: string, before: string, after: string): string | null {
  const words = flat(inside);
  // "[T]he", "agree[s]": letters a quotation changes.
  if (/[\p{L}\p{N}]$/u.test(before) || /^[\p{L}\p{N}]/u.test(after)) return null;
  if ((before.match(/["“”]/g) ?? []).length % 2) return null;
  if (/^[●•_\s.…$%]*$/.test(words)) return /[●•_…]/.test(words) ? "" : null;
  if (words.length < 3 || NOT_BLANK.test(words) || !(ASKS.test(words) || /^\p{Lu}/u.test(words))) return null;
  // A sentence in brackets is a note to the reader, or words to keep or take out.
  if (/[.;?!]\s|[.;?!]$/.test(words) || words.split(" ").length > 8) return null;
  return words.replace(/^(?:insert|enter|add|fill in|specify|state)\s+(?:the\s+|an?\s+)?/i, "").replace(/^●\s*/, "");
}

const FOUND = /\[(?:AUTHORITY )?NEEDED:\s*([^\]]*)\]|\[([^[\]]{0,80})\]|_{3,}(?:\s?_{3,})*/g;

/**
 * The blanks a document has, in its order, those that ask for the same thing in the same words together. What's only
 * suggested, in a footnote, or in a quotation or code isn't gone through.
 */
export function blanksIn(content: DocJSON): DocBlanks {
  const labels = new Map<DocJSON, string>();
  for (const n of numberDocument(content)) labels.set(n.at, n.label);
  const found: DocBlank[] = [];
  const skipped = new Set<BlankSkipped>();
  let signing = 0;
  let under: string | undefined;
  textBlocks(content).forEach(({ block, change, quoted }, index) => {
    const children = block.content ?? [];
    if (children.some((c) => c.type === FOOTNOTE && new RegExp(NEEDED.source).test(footnoteText(c)))) skipped.add("footnotes");
    if (block.type === "codeBlock" || quoted) return;
    // A character for each position. What's suggested is one no blank has, and a merge field reads by its name beside it.
    let line = "";
    let reads = "";
    const fields: { start: number; key: string; at: number }[] = [];
    for (const child of children) {
      const size = sizeOf(child);
      const kept = suggested(child) || change !== undefined || marked(child, "code");
      if (child.type === MERGE_FIELD && !kept) fields.push({ start: line.length, key: String(child.attrs?.key ?? ""), at: reads.length });
      if (kept && (child.type === MERGE_FIELD || new RegExp(FOUND.source).test(child.text ?? "")) && !marked(child, "code")) skipped.add("suggested");
      line += typeof child.text === "string" && !kept ? child.text : standsFor(child, size);
      reads += child.type === MERGE_FIELD ? mergeFieldText(String(child.attrs?.key ?? "")) : typeof child.text === "string" ? (change === "added" || marked(child, "insertion") ? "" : child.text) : "";
    }
    if (block.type === "heading") under = flat([labels.get(block), reads].filter(Boolean).join(" ")) || under;
    const add = (asks: string, place: Omit<BlankPlace, "block">, key?: string) => {
      const same = asks ? found.find((b) => (key ? b.key === key : !b.key && b.asks.toLowerCase() === asks.toLowerCase())) : undefined;
      if (same) same.places.push({ block: index, ...place });
      else found.push({ asks, ...(key ? { key } : {}), ...(under && block.type !== "heading" ? { under } : {}), places: [{ block: index, ...place }] });
    };
    /** The words beside a place, with its line's merge fields by their names. */
    const beside = (start: number, end: number) => {
      const named = (from: number, to: number) => {
        let [text, at] = ["", from];
        for (const f of fields) if (f.start >= from && f.start < to) [text, at] = [text + line.slice(at, f.start) + mergeFieldText(f.key), f.start + 1];
        return text + line.slice(at, to);
      };
      return { before: named(0, start).slice(-BLANK_AROUND), after: named(end, line.length).slice(0, BLANK_AROUND) };
    };
    const here: { start: number; put: () => void }[] = fields.map(({ start, key }) => ({
      start,
      put: () => add(mergeFieldLabel(key), { start, size: 1, shows: mergeFieldText(key), ...beside(start, start + 1) }, key),
    }));
    for (const m of line.matchAll(FOUND)) {
      const [start, end] = [m.index, m.index + m[0].length];
      const around = beside(start, end);
      const place = { start, size: m[0].length, shows: m[0], ...around };
      const asks = m[1] !== undefined ? flat(m[1]) || "What goes here" : m[2] !== undefined ? bracketAsks(m[2], line.slice(0, start), line.slice(end)) : "";
      if (asks === null) continue;
      const rest = flat(line.replace(/_+/g, " "));
      const label = flat(line.slice(0, start)).split(/_{3,}|\t/).at(-1)!.trim();
      const signs = asks ? SIGNS.test(asks) && !/^(?:signatory|signer)'?s? name/i.test(asks) : !rest || SIGNS_HERE.test(label) || SIGNS_HERE.test(rest) || (rest.split(" ").length <= 5 && SIGNS.test(rest)) || THE_DAY.test(line.slice(Math.max(0, start - 24), end + 12));
      if (signs) {
        signing++;
        continue;
      }
      here.push({ start, put: () => add(asks, place) });
    }
    for (const one of here.sort((a, b) => a.start - b.start)) one.put();
  });
  return { blanks: found, signing, skipped: [...skipped] };
}

/** A value as it goes in at a place: without the sign or the unit that's beside it already ("$____", "____ days"). */
export function valueAt(value: string, { before, after }: Pick<BlankPlace, "before" | "after">): string {
  let text = flat(value);
  if (/\$\s*$/.test(before)) text = text.replace(/^\$\s*/, "");
  // "$14,200 a month" in "$____ per month": however each says it.
  const per = /^\s*(?:per|an?|each|every|\/)\s*(hour|day|week|month|quarter|year)(?!\p{L})/iu.exec(after)?.[1];
  const unit = /^\s*(%|percent|dollars?|(?:business\s+|calendar\s+)?(?:hours?|days?|weeks?|months?|years?))(?!\p{L})/iu.exec(after)?.[1];
  const said = per
    ? new RegExp(`(?:[\\s,]*(?:per|an?|each|every|/)\\s*${per}|\\s+${per === "day" ? "dai" : per}ly)$`, "i")
    : unit
      ? new RegExp(`\\s*${unit.replace(/s$/i, "").replace(/\s+/g, "\\s+")}s?$`, "i")
      : null;
  if (said?.test(text) && text.replace(said, "")) text = text.replace(said, "");
  // A full stop that's there already.
  return /^\s*\./.test(after) && !/\b(?:inc|ltd|co|corp|jr|sr|[ap]\.m)\.$/i.test(text) ? text.replace(/\.$/, "") : text;
}

const FILLS = /^(?:(?:can|could|would) you |please |spector,? )*(?:smart fill|(?:fill|complete)(?: (?:in|out|up))?\b.*\b(?:blanks?|fields?|placeholders?|merge fields?|brackets?)\b.*)$/i;
/** Whether what's asked is to fill in the blanks, and nothing more. */
export const asksToFill = (request: string): boolean => {
  const asked = flat(request).replace(/[.!?]+$/, "");
  return asked.split(" ").length <= 14 && FILLS.test(asked) && !/\b(?:with|as|using) (?!(?:the |our |my )?(?:records?|clients?|matters?|files?|firm|what))/i.test(asked);
};

/**
 * The merge field that a blank is, or is called the same as ("[Client name]"), of those the client's, the matter's and
 * the firm's own pages fill: its value takes no model. "[Date]" isn't one: which day it means, only the text says.
 */
export function recordFieldOf({ key, asks }: Pick<DocBlank, "key" | "asks">): string | null {
  const field = key ? MERGE_FIELDS.find((f) => f.key === key) : MERGE_FIELDS.find((f) => f.key !== "Agreement.Date" && f.label.toLowerCase() === asks.toLowerCase());
  return field?.fromRecord ? field.key : null;
}

/** The most different words of a document's blanks that long records are read by. */
const AROUND_WORDS = 200;
/** What the blanks ask for, and the words around them: what a long agreement is read by, to fill them. */
export function aroundBlanks(blanks: readonly DocBlank[]): string {
  const words = new Set<string>();
  for (const { asks, under = "", places } of blanks)
    for (const word of [asks, under, ...places.slice(0, 3).map((p) => `${p.before} ${p.after}`)].join(" ").match(/[\p{L}\d][\p{L}\d.,/-]*[\p{L}\d]/gu) ?? []) {
      if (words.size >= AROUND_WORDS) return [...words].join(" ");
      words.add(word.toLowerCase());
    }
  return [...words].join(" ");
}
