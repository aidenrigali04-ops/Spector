import { fold } from "../crm/search";
import { zonedParts, zonedTime } from "../crm/time";

/*
 * Search in Messages. What's in the box is the whole search: words, "a phrase", -left out, and Slack's modifiers. The
 * filter menus write modifiers, so a search is always text that can be copied, changed and come back to.
 *
 * A word is a run of letters and digits, without case, accents or apostrophes, here and in the database
 * (private.search_words): "non-compete" is two words side by side, and so is "5.1".
 */

export type SearchKey = "in" | "from" | "to" | "has" | "is" | "before" | "after" | "on" | "during";
export type SearchHas = "link" | "file" | "pin" | "reaction" | "task";
export type SearchIs = "thread" | "saved";

export const SEARCH_HAS: Record<SearchHas, string> = { link: "A link", file: "A file", pin: "A pin", reaction: "A reaction", task: "A task" };
export const SEARCH_IS: Record<SearchIs, string> = { thread: "In a thread", saved: "Saved for later" };
/** Each modifier, and what goes after it. */
export const SEARCH_KEYS: Record<SearchKey, string> = {
  in: "a channel or a person",
  from: "who wrote it",
  to: "who it was said to",
  has: "a link, file, pin, reaction or task",
  is: "in a thread, or saved",
  before: "a date",
  after: "a date",
  on: "a date",
  during: "a month, week or year",
};
const DAY_KEYS: ReadonlySet<SearchKey> = new Set<SearchKey>(["before", "after", "on", "during"]);

export interface SearchPart {
  /** A modifier's key. Null for a word or a phrase. */
  key: SearchKey | null;
  value: string;
  /** Typed between quotes: words are a phrase. */
  quoted: boolean;
  /** Left out, by the minus before it: a word, a phrase, a conversation or an author. */
  not: boolean;
}

const PART = /(-?)(?:(in|from|to|has|is|before|after|on|during):)?(?:"([^"]*)"?|([^\s"]\S*))/giu;

/** What was typed, a part at a time. A modifier that says nothing that can be read is a word like any other. */
export function parseSearch(text: string): SearchPart[] {
  const parts: SearchPart[] = [];
  for (const [whole, minus, typedKey, phrase, word] of text.matchAll(PART)) {
    const key = (typedKey?.toLowerCase() as SearchKey | undefined) ?? null;
    const value = (phrase ?? word ?? "").trim();
    const part: SearchPart = { key, value, quoted: phrase !== undefined, not: minus === "-" };
    // A modifier that's still being typed.
    if (key && !value.replace(/^[@#]/, "")) continue;
    if (/^-?(in|from|to|has|is|before|after|on|during):$/i.test(whole)) continue;
    if (key ? reads(part) : wordsIn(value).length) parts.push(part);
    else if (key && wordsIn(value).length) parts.push({ key: null, value: whole.replace(/^-/, "").replaceAll('"', ""), quoted: false, not: part.not });
  }
  return parts;
}

function reads({ key, value, not }: SearchPart): boolean {
  if (key === "in" || key === "from") return true;
  if (not) return false;
  if (key === "has") return value.toLowerCase() in SEARCH_HAS;
  if (key === "is") return value.toLowerCase() in SEARCH_IS;
  return key === "to" || readDay(value) !== null;
}

/** One part as it's typed. */
export const searchPart = ({ key, value, quoted, not }: SearchPart): string => `${not ? "-" : ""}${key ? `${key}:` : ""}${quoted || /\s/.test(value) ? `"${value.replaceAll('"', "")}"` : value}`;

export const searchText = (parts: readonly SearchPart[]): string => parts.map(searchPart).join(" ");

/** Whether there's anything to look for: more than what to leave out. */
export const searchesFor = (parts: readonly SearchPart[]): boolean => parts.some((p) => !p.not);

/** The search with one modifier's values replaced, as a menu does: `values` as they're read, none to take it away. */
export function withModifier(text: string, key: SearchKey, values: readonly string[]): string {
  // Days are one choice: picking "last week" replaces "before:".
  const gone = (p: SearchPart) => p.key !== null && !p.not && (p.key === key || (DAY_KEYS.has(key) && DAY_KEYS.has(p.key)));
  return searchText([...parseSearch(text).filter((p) => !gone(p)), ...values.map((value) => ({ key, value, quoted: false, not: false }))]);
}

// ─── Words ───

export interface FoundWord {
  /** Without case, accents or apostrophes. */
  word: string;
  from: number;
  to: number;
}

/** From a letter or a digit: an emoji's own marks aren't a word. */
const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:['’‘ʼ][\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*/gu;

/** The words in a text, as the database indexes them, and where each is. */
export const wordsIn = (text: string): FoundWord[] =>
  [...text.matchAll(WORD)].map((m) => ({ word: fold(m[0]).replace(/['’‘ʼ]/g, ""), from: m.index, to: m.index + m[0].length }));

/** A word, and it in the plural or the singular: "agreements" finds "agreement", and "party" finds "parties". */
function forms(word: string): string[] {
  const other =
    word.length < 4 || /\d/.test(word) ? null
    : word.endsWith("ies") ? `${word.slice(0, -3)}y`
    : /(ss|sh|ch|x|z)es$/.test(word) ? word.slice(0, -2)
    : /[^su]s$/.test(word) && !word.endsWith("is") ? word.slice(0, -1)
    : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies`
    : null;
  return other ? [word, other] : [word];
}

/** A number, or a letter alone, is only itself: "30" isn't "300". Other words are found from their start. */
const wholeOnly = (word: string) => /^\d+$/.test(word) || word.length < 2;

/** The words and phrases a search has in it, those left out apart. */
const terms = (parts: readonly SearchPart[]) => parts.filter((p) => p.key === null).map((p) => ({ words: wordsIn(p.value).map((w) => w.word), exact: p.quoted, not: p.not }));

/**
 * The search's words for Postgres' to_tsquery('simple', …), or null without any. Every word is there, from its start
 * unless it's in a phrase, and none that's left out.
 */
export function searchQuery(parts: readonly SearchPart[]): string | null {
  const word = (w: string, exact: boolean) => (exact || wholeOnly(w) ? `'${w}'` : `'${w}':*`);
  const out = terms(parts).map(({ words, exact, not }) => {
    const last = words.at(-1)!;
    const end = exact ? word(last, true) : forms(last).map((f) => word(f, false)).join(" | ");
    const whole = [...words.slice(0, -1).map((w) => word(w, true)), end.includes("|") ? `(${end})` : end].join(" <-> ");
    return `${not ? "!" : ""}(${whole})`;
  });
  return out.length ? out.join(" & ") : null;
}

/** Whether a search has words to find, and not only filters or what to leave out. */
export const findsWords = (parts: readonly SearchPart[]): boolean => searchQuery(parts.filter((p) => !p.not)) !== null;

/** Where a text has the words searched for, in order, so they can be marked. */
export function matchRanges(text: string, parts: readonly SearchPart[]): [number, number][] {
  const found = wordsIn(text);
  const ranges: [number, number][] = [];
  for (const { words, exact, not } of terms(parts)) {
    if (not) continue;
    const ends = exact ? [words.at(-1)!] : forms(words.at(-1)!);
    const isEnd = (w: string) => ends.some((e) => (exact || wholeOnly(e) ? w === e : w.startsWith(e)));
    for (let i = 0; i + words.length <= found.length; i++)
      if (words.every((w, k) => (k === words.length - 1 ? isEnd(found[i + k]!.word) : found[i + k]!.word === w))) ranges.push([found[i]!.from, found[i + words.length - 1]!.to]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const r of ranges) {
    const last = merged.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}

export interface Excerpt {
  text: string;
  /** What to mark in it. */
  marks: [number, number][];
}

/** The part of a message that shows why it was found: a line of it, up to `max` characters, around the first match. */
export function excerpt(body: string, parts: readonly SearchPart[], max = 280): Excerpt {
  const text = body.replace(/\s+/g, " ").trim();
  const marks = matchRanges(text, parts);
  if (text.length <= max) return { text, marks };
  const words = wordsIn(text);
  // A little of what comes before the first match, from the start of a word.
  const lead = Math.max(0, Math.min((marks[0]?.[0] ?? 0) - Math.floor(max / 4), text.length - max));
  const start = lead === 0 ? 0 : (words.find((w) => w.from >= lead)?.from ?? lead);
  const end = start + max >= text.length ? text.length : (words.findLast((w) => w.to <= start + max && w.to > start)?.to ?? start + max);
  const shift = (start > 0 ? 1 : 0) - start;
  return {
    text: `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`,
    marks: marks.filter(([a, b]) => a >= start && b <= end).map(([a, b]) => [a + shift, b + shift]),
  };
}

// ─── Names ───

/** Whether a person or a channel is the one named: by all of the name, or by the start of any word in it. */
export function namedBy(value: string, name: string): boolean {
  const typed = wordsIn(value).map((w) => w.word);
  const words = wordsIn(name).map((w) => w.word);
  return typed.length > 0 && words.some((_, i) => typed.every((t, k) => (k === typed.length - 1 ? words[i + k]?.startsWith(t) : words[i + k] === t)));
}

/** Of these, whoever a value names: the one with that very name if there is one, or else everyone it could be. */
export function named<T>(value: string, all: readonly T[], nameOf: (t: T) => string): T[] {
  const plain = value.replace(/^[@#]/, "");
  const same = all.filter((t) => fold(nameOf(t)) === fold(plain));
  return same.length ? same : all.filter((t) => namedBy(plain, nameOf(t)));
}

// ─── Days ───

/** A stretch of days as dates: from the first, up to but not including `to`. */
interface Days {
  from: string;
  to: string;
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");
const oneDay = (date: string): Days => ({ from: date, to: addDays(date, 1) });
const month = (year: number, m: number): Days => ({ from: `${year}-${pad(m)}-01`, to: m === 12 ? `${year + 1}-01-01` : `${year}-${pad(m + 1)}-01` });
const year = (y: number): Days => ({ from: `${y}-01-01`, to: `${y + 1}-01-01` });
const real = (y: number, m: number, d: number) => y >= 1970 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** By name or by its first three letters or more: "sep", "sept", "september". */
const nameAt = (names: readonly string[], s: string) => (s.length < 3 ? -1 : names.findIndex((n) => n.startsWith(s)));

const RELATIVE: Record<string, (today: string) => Days> = {
  today: oneDay,
  yesterday: (t) => oneDay(addDays(t, -1)),
  "this week": (t) => ({ from: addDays(t, -weekdayOf(t)), to: addDays(t, 7 - weekdayOf(t)) }),
  "last week": (t) => ({ from: addDays(t, -weekdayOf(t) - 7), to: addDays(t, -weekdayOf(t)) }),
  "this month": (t) => month(Number(t.slice(0, 4)), Number(t.slice(5, 7))),
  "last month": (t) => (t.slice(5, 7) === "01" ? month(Number(t.slice(0, 4)) - 1, 12) : month(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1)),
  "this year": (t) => year(Number(t.slice(0, 4))),
  "last year": (t) => year(Number(t.slice(0, 4)) - 1),
};
/** 0 for a Sunday, when the week starts, as the calendar has it. */
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** A day, week, month or year as it's typed, given today's date; null when it can't be read. */
function readDay(value: string): ((today: string) => Days) | null {
  const v = fold(value).replace(/[\s_-]+/g, " ").trim();
  const plain = v === "week" || v === "month" || v === "year" ? `this ${v}` : v;
  if (plain in RELATIVE) return RELATIVE[plain]!;
  const weekday = nameAt(WEEKDAYS, v);
  // The latest there has been, today among them.
  if (weekday >= 0) return (today) => oneDay(addDays(today, -((weekdayOf(today) - weekday + 7) % 7)));
  const [first = "", second = "", third = ""] = v.replaceAll(",", "").split(" ");
  const m = nameAt(MONTHS, first) + 1;
  if (m && !second) return (today) => month(Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < m ? 1 : 0), m);
  if (m && /^\d{4}$/.test(second) && !third) return real(Number(second), m, 1) ? () => month(Number(second), m) : null;
  // "Dec 4" is the latest there has been, and "Dec 4 2025" that one.
  if (m && /^\d{1,2}$/.test(second) && (!third || /^\d{4}$/.test(third))) return dated(third ? Number(third) : null, m, Number(second));
  if (/^\d{4}$/.test(v)) return real(Number(v), 1, 1) ? () => year(Number(v)) : null;
  const iso = /^(\d{4}) (\d{1,2})(?: (\d{1,2}))?$/.exec(v);
  if (iso) return !iso[3] ? (real(Number(iso[1]), Number(iso[2]), 1) ? () => month(Number(iso[1]), Number(iso[2])) : null) : dated(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const us = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(v);
  if (us) return dated(!us[3] ? null : us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]), Number(us[1]), Number(us[2]));
  return null;
}

function dated(y: number | null, m: number, d: number): ((today: string) => Days) | null {
  if (y !== null) return real(y, m, d) ? () => oneDay(`${y}-${pad(m)}-${pad(d)}`) : null;
  // A leap year, so Feb 29 is a day some years have.
  if (!real(2024, m, d)) return null;
  return (today) => {
    let y = Number(today.slice(0, 4));
    while (!real(y, m, d) || `${y}-${pad(m)}-${pad(d)}` > today) y--;
    return oneDay(`${y}-${pad(m)}-${pad(d)}`);
  };
}

/** When a search's days start and end, on the firm's clocks. Before and after leave out the days they name. */
export function searchTimes(parts: readonly SearchPart[], now: Date, timeZone: string): { since: string | null; until: string | null } {
  const today = zonedParts(now, timeZone).date;
  let since: string | null = null;
  let until: string | null = null;
  for (const { key, value } of parts) {
    if (!key || !DAY_KEYS.has(key)) continue;
    const days = readDay(value)?.(today);
    if (!days) continue;
    const [from, to] = key === "before" ? [null, days.from] : key === "after" ? [days.to, null] : [days.from, days.to];
    if (from && (!since || from > since)) since = from;
    if (to && (!until || to < until)) until = to;
  }
  const at = (date: string | null) => date && zonedTime(date, "00:00", timeZone);
  return { since: at(since), until: at(until) };
}

// ─── Suggestions ───

export interface SearchSuggestion {
  /** What it adds: "from:", "#vendor-nda", "Rachel Torres". */
  label: string;
  hint?: string;
  /** The box, once it's chosen, and where the caret goes. */
  text: string;
  caret: number;
}

const MODIFIER = /^(-?)(in|from|to|has|is|before|after|on|during):(.*)$/iu;
/** The part the caret is in, or right after. */
const partAt = (text: string, caret: number) => [...text.matchAll(PART)].find((m) => m.index < caret && caret <= m.index + m[0].length);

/** The modifier being typed at the caret: "from" in `contract from:ra`. */
export function modifierAt(text: string, caret: number): SearchKey | null {
  const here = partAt(text, caret);
  const m = here && MODIFIER.exec(text.slice(here.index, caret));
  return m ? (m[2]!.toLowerCase() as SearchKey) : null;
}

const DAY_WORDS = ["today", "yesterday", "this week", "last week", "this month", "last month", "this year", "last year"];
const MOST = 8;

/** Ways to finish what's being typed at the caret: a modifier, or what goes after one. Nothing for a plain word. */
export function suggestSearch(text: string, caret: number, known: { channels: readonly string[]; people: readonly string[] }): SearchSuggestion[] {
  const here = partAt(text, caret);
  const start = here?.index ?? caret;
  const part = text.slice(start, caret);
  // What's chosen takes the place of all of it, or up to the next space when its quotes are still open.
  const open = here !== undefined && here[3] !== undefined && !/"[^"]*"$/.test(here[0]);
  const rest = open || !here ? text.slice(caret).replace(/^\S*/, "") : text.slice(start + here[0].length);
  const put = (typed: string, more: boolean) => {
    const head = `${text.slice(0, start)}${typed}${more ? "" : " "}`;
    return { text: `${head}${rest.trimStart()}`, caret: head.length };
  };
  const m = MODIFIER.exec(part);
  if (!m) {
    if (part.startsWith("-") || part.startsWith('"')) return [];
    return (Object.entries(SEARCH_KEYS) as [SearchKey, string][]).filter(([k]) => k.startsWith(part.toLowerCase())).map(([k, hint]) => ({ label: `${k}:`, hint, ...put(`${k}:`, true) }));
  }
  const key = m[2]!.toLowerCase() as SearchKey;
  const typed = m[3]!.replaceAll('"', "");
  const value = (label: string, v: string, hint?: string): SearchSuggestion => ({ label, hint, ...put(searchPart({ key, value: v, quoted: false, not: m[1] === "-" }), false) });
  const starts = (name: string) => !typed.replace(/^[@#]/, "") || namedBy(typed.replace(/^[@#]/, ""), name);
  const people = (typed.startsWith("#") ? [] : known.people.filter(starts)).map((p) => value(p, p));
  if (key === "from" || key === "to") return [...("me".startsWith(typed.toLowerCase()) ? [value("me", "me", "You")] : []), ...people].slice(0, MOST);
  if (key === "in") return [...(typed.startsWith("@") ? [] : known.channels.filter(starts).map((c) => value(`#${c}`, `#${c}`))), ...people.map((p) => ({ ...p, hint: "Direct messages" }))].slice(0, MOST);
  if (key === "has" || key === "is")
    return Object.entries(key === "has" ? SEARCH_HAS : SEARCH_IS).filter(([k]) => k.startsWith(typed.toLowerCase())).map(([k, hint]) => value(k, k, hint));
  return DAY_WORDS.filter((d) => d.startsWith(typed.toLowerCase().replace(/[-_]/g, " "))).map((d) => value(d, d));
}
