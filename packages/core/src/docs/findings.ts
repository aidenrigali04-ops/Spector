import { compareLines } from "./compare";
import type { DocPassage, DocPassageRun, PassageLink } from "./passages";

/*
 * Findings in a document (Slice 8, Task 38): its defined terms, its dates, and what changed since an earlier version.
 * The model names things and says what they are; what can be counted or read is counted and read here, from the text:
 * where a term is defined and how often it's used, which day a written date is, and which paragraphs changed. The text
 * is the document as it stands: words only suggested aren't in it yet, and words suggested out still are.
 */

export const FINDING_KINDS = ["terms", "dates", "changes"] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** The most of each that one answer lists. */
export const TERMS_MAX = 200;
export const DATES_MAX = 200;
/** The most changed paragraphs one comparison reads. */
export const CHANGES_MAX = 150;

/** A term the document defines. */
export interface TermFinding {
  term: string;
  /** What it means, in a few words. */
  meaning: string;
  defined: PassageLink[];
  /** How often the text uses it, where it's defined and in headings not counted. */
  uses: number;
  /** Numbers and quoted words in it that the text it points to doesn't have. */
  unsure: string[];
}

/** A term that's used as if it were defined, and isn't. */
export interface LooseTerm {
  term: string;
  /** The defined term it seems to stand for ("Tenant" for "Lessee"), if there is one. */
  meant: string | null;
  used: PassageLink[];
}

export interface DateFinding {
  /** Its words, exactly as the document has them. */
  words: string;
  /** What happens then. */
  what: string;
  /** The day the words name (YYYY-MM-DD), read here and never by the model. Null for "thirty days after closing". */
  date: string | null;
  /** The words are only suggested: the document doesn't say it yet. */
  suggested?: true;
  from: PassageLink;
  /** Numbers and quoted words in it that the text it points to doesn't have. */
  unsure: string[];
}

export interface ChangeFinding {
  what: string;
  changes: DocChange[];
  /** Numbers and quoted words in it that the text it points to doesn't have. */
  unsure: string[];
}

export type DocFindings =
  /** `dropped`: how many were left out, because the text doesn't bear them out or the list was full. */
  | { status: "terms"; terms: TermFinding[]; loose: LooseTerm[]; dropped: number }
  | { status: "dates"; dates: DateFinding[]; dropped: number }
  | { status: "changes"; points: ChangeFinding[]; /** Changed paragraphs no point is about. */ rest: DocChange[] }
  /** Nothing of the kind in it; for changes, the text is the same. */
  | { status: "none" }
  | { status: "empty" }
  | { status: "too_long" }
  /** More changed than one comparison goes through. */
  | { status: "too_many" }
  /** An answer came back, and nothing in it held up against the text. */
  | { status: "unbacked" }
  | { status: "refused" };

const link = ({ index, label, text }: PassageLink): PassageLink => ({ index, label, text });
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
/** Taken as letters in a pattern. A hyphen is one already, and can't be escaped in a "u" pattern. */
const plain = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

const read = (p: DocPassage, without: DocPassageRun["change"]) => [p.runs, ...p.notes].map((runs) => runs.filter((r) => r.change !== without).map((r) => r.text).join("")).join("\n");
/** A passage's words and footnotes as the document stands: what's only suggested in isn't in it, and what's suggested out is. */
export function asItStands(p: DocPassage): string {
  let text = STANDS.get(p);
  if (text === undefined) STANDS.set(p, (text = read(p, "added")));
  return text;
}
/** Kept while the passage is: a long contract's are read again for each of its terms. */
const STANDS = new WeakMap<DocPassage, string>();
/** The same with every suggestion made. */
export const asSuggested = (p: DocPassage): string => read(p, "removed");

/* ───────────────────────────── terms ───────────────────────────── */

const spaced = (term: string) => flat(term).split(" ").map(plain).join("\\s+");
const OPEN = "[\"“‘']";
const CLOSE = "[,.]?[\"”’']";
const quotedPattern = (term: string) => `${OPEN}${spaced(term)}${CLOSE}`;
const ANY_QUOTED = `${OPEN}[^\"“”]{1,80}?${CLOSE}`;

/** A word's singular and plural, as many as it might have: "Party" and "Parties", "Services" and "Service". */
function numbers(word: string): string[] {
  const plurals = (w: string) => (/[^aeiou]y$/i.test(w) ? [`${w.slice(0, -1)}ies`] : /(?:s|x|z|ch|sh)$/i.test(w) ? [`${w}es`] : [`${w}s`]);
  const one = /ies$/i.test(word) ? [`${word.slice(0, -3)}y`] : /(?:s|x|z|ch|sh)es$/i.test(word) ? [word.slice(0, -2), word.slice(0, -1)] : /[^su]s$/i.test(word) ? [word.slice(0, -1)] : [];
  return [word, ...plurals(word), ...one];
}

/** A term as one and as many, itself first: "Party" and "Parties" are defined by the same words. */
export const formsOf = (term: string): string[] => {
  const words = flat(term).split(" ");
  return [...new Set((/\p{L}$/u.test(term) ? numbers(words.at(-1)!) : [words.at(-1)!]).map((last) => [...words.slice(0, -1), last].join(" ")))];
};

/** The term as it's written in the text: whole words, any spacing, one or many, its possessive, and all in capitals. */
function termPattern(term: string): RegExp {
  const parts = flat(term).split(" ");
  const last = parts.pop()!;
  const forms = (/\p{L}$/u.test(last) ? numbers(last) : [last]).map((w) => [...parts, w].join(" "));
  const all = [...new Set(forms.flatMap((f) => [f, f.toUpperCase()]))].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${all.map(spaced).join("|")})(?:['’][sS]?)?(?![\\p{L}\\p{N}])`, "gu");
}

/** Whether a text may have the term at all, before it's looked for: most of a long contract's paragraphs have none of one. */
function mayHave(term: string): (text: string) => boolean {
  const [first = "", ...more] = flat(term).split(" ");
  // One and many of a word begin alike: "Party", "Parties".
  const start = more.length ? first : first.slice(0, Math.max(1, first.length - 3));
  const capitals = start.toUpperCase();
  return (text) => text.includes(start) || text.includes(capitals);
}

const MEANS = "(?:means?|refers?\\s+to|includes?|(?:has|have)\\s+the\\s+(?:following\\s+)?meanings?|(?:is|are)\\s+defined)\\b";
/** Between a quoted term and what it means: other names for it, a bracket, and "as used in this Lease". */
const BETWEEN = `(?:\\s*,?\\s*(?:and|or)\\s+(?:the\\s+)?${ANY_QUOTED})*(?:\\s*\\([^()]{0,120}\\))?(?:\\s*,?\\s*(?:as\\s+used|when\\s+used|as\\s+defined)?\\s*(?:herein|in\\s+th(?:is|ese)\\s+[\\p{L} ]{1,40}?))?(?:\\s*,)?\\s+(?:(?:shall|will)\\s+)?`;
/** "Has the meaning set forth in Section 4.1", "is defined in the Lease": it's defined there, and not here. */
const ELSEWHERE = /^(?:(?:has|have)\s+the\s+(?:following\s+)?meanings?(?!\s*:)|(?:is|are)\s+defined)[^.;]{0,80}?\b(?:in|by|under|above|below)\b/iu;
/** What may stand in a bracket just before the term it gives: "(the", "(each, a", "(hereinafter referred to as the". */
const LEADS = /(?:\b(?:the|this|these|those|an?|each|any|such|all|both|either|collectively|together|individually|jointly|severally|and|or|as|being|also|sometimes|hereinafter|hereafter|herein|called|known|referred\s+to|in\s+(?:such|its|that)\s+capacity)|[,:;])\s*$/iu;
const OUTRIGHT = "(?:\\b(?:hereinafter|hereafter|(?:herein|hereinafter|hereafter)\\s+(?:called|known\\s+as|referred\\s+to\\s+as)|referred\\s+to\\s+(?:herein|hereinafter|hereafter|in\\s+this\\s+\\p{L}+)\\s+as)\\s*,?\\s+(?:the\\s+)?)";

export interface Definition {
  /** Where the definition ends in the text. */
  end: number;
  /** It says the meaning is in another place, or only names the term beside something: a definition when there's no other. */
  weak: boolean;
}

/** Whether what stands in a bracket before a quoted term leads up to it, as in "Bellhaven and its affiliates, the". */
function leadsUp(lead: string): boolean {
  let rest = lead.trimEnd();
  let comma = false;
  for (let m = LEADS.exec(rest); m && m[0]; m = LEADS.exec(rest)) {
    comma ||= /[,:;]/.test(m[0]);
    rest = rest.slice(0, m.index).trimEnd();
  }
  return !rest || comma || /["”’']$/.test(rest);
}

/**
 * Where `text` defines `term`: the term in quotation marks, and then "means" or the like; or inside brackets, as in
 * (the "Lease") and (together, "Rent"); or after "hereinafter"; or at the start, before a colon. Null when it only
 * mentions it: a quoted word on its own doesn't define anything, and neither does (as "Rent" is defined above).
 */
export function definitionIn(text: string, term: string): Definition | null {
  if (!mayHave(term)(text)) return null;
  const quoted = quotedPattern(term);
  let weak: Definition | null = null;
  for (const m of text.matchAll(new RegExp(quoted, "gu"))) {
    const end = m.index + m[0].length;
    const [before, after] = [text.slice(0, m.index), text.slice(end)];
    const means = new RegExp(`^${BETWEEN}(?=${MEANS})`, "iu").exec(after);
    // (as "Rent" is defined above)
    if (means && /\bas\s+(?:the\s+)?$/iu.test(before)) continue;
    if (means) {
      const said = { end, weak: ELSEWHERE.test(after.slice(means[0].length)) };
      if (!said.weak) return said;
      weak ??= said;
      continue;
    }
    if (new RegExp(`${OUTRIGHT}$`, "iu").test(before)) return { end, weak: false };
    const open = before.lastIndexOf("(");
    const inside = open >= 0 && !before.slice(open).includes(")") && after.includes(")");
    if (inside && leadsUp(before.slice(open + 1)) && !/^\s*(?:(?:is|are|was|were)\b|(?:as\s+)?(?:used|defined)\b)/iu.test(after)) return { end, weak: false };
    if (!before.trim() && /^\s*[:–—]\s*\S/u.test(after)) weak ??= { end, weak: true };
  }
  return weak;
}
export const definesTerm = (text: string, term: string): boolean => definitionIn(text, term) !== null;

/**
 * The passages that define `term`, as the document stands. Where one says what it means, those that only point there
 * (an index of defined terms) aren't second definitions of it.
 */
export function definersOf(term: string, passages: readonly DocPassage[]): DocPassage[] {
  const found = passages.flatMap((p) => {
    const definition = definitionIn(asItStands(p), term);
    return definition ? [{ p, weak: definition.weak }] : [];
  });
  const own = found.filter((f) => !f.weak);
  if (own.length) return own.map((f) => f.p);
  if (found.length) return [found[0]!.p];
  // A table of definitions: the term in one cell, in quotation marks, and what it means in the next.
  const whole = new RegExp(`^\\s*${quotedPattern(term)}\\s*$`, "u");
  return passages.filter((p) => p.cell && whole.test(asItStands(p)) && passages.some((q) => q.cell && q.cell.table === p.cell!.table && q.cell.row === p.cell!.row && q.cell.column === p.cell!.column + 1)).slice(0, 1);
}

/** Whether the text puts `term` in quotation marks anywhere: then it may be defined in a way that isn't known here. */
export const quotesTerm = (term: string, passages: readonly DocPassage[]): boolean => {
  const pattern = new RegExp(quotedPattern(term), "u");
  return passages.some((p) => pattern.test(asItStands(p)));
};

/** A text without the longer terms that have `term` in them: "Base Rent" isn't a use of "Rent". */
function withoutLonger(term: string, others: readonly string[]): (text: string) => string {
  const own = termPattern(term);
  const may = mayHave(term);
  const longer = others.filter((o) => flat(o).length > flat(term).length && may(o) && (flat(o).match(own)?.length ?? 0) > 0).map((o) => ({ pattern: termPattern(o), may: mayHave(o) }));
  return (text) => longer.reduce((all, o) => (o.may(all) ? all.replace(o.pattern, (m) => " ".repeat(m.length)) : all), text);
}

/**
 * How often the text uses `term`: not in headings, not in what leads up to its definition, and not as part of one of
 * the document's `others`, its other terms.
 */
export function usesOf(term: string, passages: readonly DocPassage[], defined: readonly PassageLink[], others: readonly string[] = []): number {
  const pattern = termPattern(term);
  const [may, alone] = [mayHave(term), withoutLonger(term, others)];
  const at = new Set(defined.map((d) => d.index));
  return passages.reduce((n, p) => {
    if (p.kind === "heading") return n;
    const text = asItStands(p);
    if (!may(text)) return n;
    const from = at.has(p.index) ? (definitionIn(text, term)?.end ?? text.length) : 0;
    return n + (alone(text).slice(from).match(pattern)?.length ?? 0);
  }, 0);
}

/** Where the text uses `term`, in order, and not as part of one of its `others`. */
export const placesOf = (term: string, passages: readonly DocPassage[], others: readonly string[] = []): PassageLink[] => {
  const pattern = termPattern(term);
  const [may, alone] = [mayHave(term), withoutLonger(term, others)];
  return passages.filter((p) => may(asItStands(p)) && alone(asItStands(p)).search(pattern) >= 0).map(link);
};

/** One word for another in the form it's in, "Lessees'" as "Tenants'". Null for a form that can't be told. */
function inItsForm(found: string, term: string, instead: string): string | null {
  const own = /['’][sS]?$/.exec(found)?.[0] ?? "";
  const base = flat(own ? found.slice(0, -own.length) : found);
  const [one, many] = [flat(term), (word: string) => [...word.split(" ").slice(0, -1), numbers(word.split(" ").at(-1)!)[1]!].join(" ")];
  const now = [[one, instead], [many(one), many(instead)]].flatMap(([was, is]) => (base === was ? [is!] : base === was!.toUpperCase() ? [is!.toUpperCase()] : []))[0];
  return now === undefined ? null : now + own;
}
/** "An Owner", and "a User". */
const AN = /^(?:[aeio]|u(?!ni|s[aeiu]|ti))/i;

/**
 * Each place a text has `term`, and what stands there with `instead` in its place, in the same form, with the "a" or
 * "an" before it. Null when one of them can't be changed so.
 */
export function insteadOf(term: string, instead: string, text: string, others: readonly string[] = []): { from: number; to: number; now: string }[] | null {
  if (!mayHave(term)(text)) return [];
  const out: { from: number; to: number; now: string }[] = [];
  for (const m of withoutLonger(term, others)(text).matchAll(termPattern(term))) {
    const now = inItsForm(m[0], term, instead);
    if (now === null) return null;
    const article = AN.test(term) === AN.test(instead) ? null : /(?<![\p{L}\p{N}])(an?)(\s+)$/iu.exec(text.slice(0, m.index));
    // A line in capitals keeps to them: "AN OWNER" where it said "A LESSEE".
    const said = article && (AN.test(instead) ? `${article[1]![0]}${/\p{Ll}/u.test(text) ? "n" : article[1]![0] === "A" ? "N" : "n"}` : article[1]![0]!);
    out.push({ from: m.index - (article?.[0].length ?? 0), to: m.index + m[0].length, now: article ? said + article[2]! + now : now });
  }
  return out;
}

/* ───────────────────────────── dates ───────────────────────────── */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const FORMS: { form: RegExp; read: (m: RegExpExecArray) => [string, string, string] }[] = [
  // March 3, 2026 · March 3rd 2026
  { form: new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})\\b`, "giu"), read: (m) => [m[3]!, m[1]!, m[2]!] },
  // 3 March 2026 · the 3rd day of March, 2026
  { form: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?${MONTH}\\s*,?\\s+(\\d{4})\\b`, "giu"), read: (m) => [m[3]!, m[2]!, m[1]!] },
  // 2026-03-03
  { form: /\b(\d{4})-(\d{2})-(\d{2})\b/g, read: (m) => [m[1]!, m[2]!, m[3]!] },
  // 3/3/2026, month first
  { form: /\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, read: (m) => [m[3]!, m[1]!, m[2]!] },
];

/** The days written in `text` with their year, in order, each with where it stands. One that isn't in the calendar is left out. */
function daysIn(text: string): { at: number; end: number; day: string }[] {
  const found: { at: number; end: number; day: string }[] = [];
  for (const { form, read } of FORMS)
    for (const m of text.matchAll(form)) {
      const [y, mon, d] = read(m as RegExpExecArray);
      const month = /^\d/.test(mon) ? Number(mon) : MONTHS.findIndex((name) => name.startsWith(mon.toLowerCase().slice(0, 3))) + 1;
      const at = new Date(Date.UTC(Number(y), month - 1, Number(d)));
      if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== Number(d)) continue;
      found.push({ at: m.index, end: m.index + m[0].length, day: at.toISOString().slice(0, 10) });
    }
  return found.sort((a, b) => a.at - b.at);
}

/** The days written in `text` with their year, in order, as YYYY-MM-DD. */
export const writtenDays = (text: string): string[] => daysIn(text).map((f) => f.day);

const WEEKDAY = "(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day,?\\s+)?";
/** What may stand before a date that is itself the day: "no later than", "on or before", "effective as of". */
const ON = new RegExp(`^(?:(?:on|by|at|the|due|until|till|through|from|starting|beginning|commencing|commences|begins|starts|effective|ending|ends|expires|expiring|dated|as\\s+of|(?:no|not)\\s+later\\s+than|on\\s+or\\s+(?:before|after))\\s+)*${WEEKDAY}$`, "iu");
const TIME = /^(?:\s*,?\s*(?:at|by|before)?\s*(?:\d{1,2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?|o'clock)|noon|midnight)(?:\s*\(?[\p{Lu}][\p{L} ]{1,30}\)?)?)?\s*[.,;]?$/iu;
/** What a day is counted from: "at least 180 days before", "the first anniversary of", "prior to". */
const COUNTED = /(?:\b(?:hours?|days?|weeks?|months?|quarters?|years?|anniversar(?:y|ies))\b[^.;]{0,40}\b(?:before|after|of|from|following|preceding|prior\s+to)|(?<!\bon\s+or\s+)\b(?:before|after|following|preceding|prior\s+to))\s+(?:the\s+)?$/iu;

/**
 * The day `words` name, where they name one: the date itself, with "on" or "no later than" and the like. Null for a day
 * that has to be worked out ("180 days before April 30, 2031"), for two days, and where `text`, which has the words in
 * it, counts from the date.
 */
export function dayNamed(words: string, text: string): string | null {
  const days = daysIn(words);
  if (days.length !== 1) return null;
  const { at, end, day } = days[0]!;
  if (!ON.test(words.slice(0, at)) || !TIME.test(words.slice(end))) return null;
  for (let from = text.indexOf(words); from >= 0; from = text.indexOf(words, from + 1)) if (COUNTED.test(text.slice(0, from))) return null;
  return day;
}

/* ───────────────────────────── changes ───────────────────────────── */

/** One paragraph that isn't as it was. `at` is where to look in the document now: for one taken out, what's after it. */
export interface DocChange {
  n: number;
  /** Its words and its footnotes', as they stood then and stand now. */
  before: string | null;
  after: string | null;
  /** The same words, in another place. */
  moved?: true;
  /** The number printed beside it, now or before. */
  label: string | null;
  at: PassageLink | null;
}

/** A change with both sides as they were read, suggestions marked, for the server to give and to check. */
export interface ReadChange extends DocChange {
  then: DocPassage | null;
  now: DocPassage | null;
  /** For a table's cell: the first cell of its row and the top cell of its column. */
  cell?: string;
}

/** A paragraph's words with what's suggested marked: a suggestion made, taken up or turned down is a change too. */
const MARK = { added: ["\u2045+", "+\u2046"], removed: ["\u2045-", "-\u2046"] } as const;
function markedText(p: DocPassage): string {
  const of = (runs: readonly DocPassageRun[]) => runs.map((r) => (r.change ? `${MARK[r.change][0]}${r.text}${MARK[r.change][1]}` : r.text)).join("");
  return flat([of(p.runs), ...p.notes.map((n) => `\u2020${of(n)}`)].join(" "));
}

const wordsIn = (p: DocPassage) => new Set(asItStands(p).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** The least two paragraphs share for one to be the other, reworded. */
const ALIKE = 0.5;
/** How alike two paragraphs are, from 0 to 1: the words they share of all they have. A cell is itself, whatever is in it. */
function alike(a: { p: DocPassage; words: Set<string> }, b: { p: DocPassage; words: Set<string> }): number {
  const [x, y] = [a.p.cell, b.p.cell];
  if (x && y) return x.table === y.table && x.row === y.row && x.column === y.column ? 1 : 0;
  if (Boolean(x) !== Boolean(y)) return 0;
  let shared = 0;
  for (const word of a.words) if (b.words.has(word)) shared++;
  return shared ? (2 * shared) / (a.words.size + b.words.size) : 0;
}

/** Which of `gone` each of `come` rewords, in order, so that together they're as alike as they can be. */
function reworded(gone: readonly DocPassage[], come: readonly DocPassage[]): Map<number, number> {
  const [g, c] = [gone, come].map((side) => side.map((p) => ({ p, words: wordsIn(p) }))) as [{ p: DocPassage; words: Set<string> }[], { p: DocPassage; words: Set<string> }[]];
  const best = Array.from({ length: g.length + 1 }, () => new Float64Array(c.length + 1));
  const like = g.map((a) => c.map((b) => alike(a, b)));
  for (let i = g.length - 1; i >= 0; i--)
    for (let j = c.length - 1; j >= 0; j--) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, like[i]![j]! >= ALIKE ? like[i]![j]! + best[i + 1]![j + 1]! : 0);
  const pairs = new Map<number, number>();
  let [i, j] = [0, 0];
  while (i < g.length && j < c.length) {
    if (like[i]![j]! >= ALIKE && best[i]![j] === like[i]![j]! + best[i + 1]![j + 1]!) pairs.set(j++, i++);
    else if (best[i]![j] === best[i]![j + 1]!) j++;
    else i++;
  }
  return pairs;
}

/** What a cell's row and column are called, by their first cells. */
function cellNames(p: DocPassage, passages: readonly DocPassage[]): string | undefined {
  if (!p.cell) return undefined;
  const { table, row, column } = p.cell;
  const named = (r: number, c: number) => (r === row && c === column ? undefined : passages.find((q) => q.cell && q.cell.table === table && q.cell.row === r && q.cell.column === c));
  return [named(row, 1), named(1, column)].flatMap((q) => (q ? [flat(asItStands(q))] : [])).join(", ") || undefined;
}

/**
 * The paragraphs that changed from `before` to `now`, in the order of the document now. Null when more did than one
 * comparison goes through: that's seen before any of them are matched up, which takes long for a document rewritten.
 */
export function changesBetween(before: readonly DocPassage[], now: readonly DocPassage[]): ReadChange[] | null {
  if (!before.length && !now.length) return [];
  const lines = (passages: readonly DocPassage[]) => passages.map(markedText).join("\n");
  const compared = compareLines(lines(before), lines(now));
  // No passages read as one empty line.
  const [mine, theirs] = [before.length ? compared.mine : [], now.length ? compared.theirs : []];
  if ([mine, theirs].some((side) => side.filter((l) => l.changed).length > CHANGES_MAX)) return null;

  const out: { then: DocPassage | null; now: DocPassage | null; at: DocPassage | null }[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < now.length) {
    const gone: DocPassage[] = [];
    const come: DocPassage[] = [];
    while (i < before.length && mine[i]!.changed) gone.push(before[i++]!);
    while (j < now.length && theirs[j]!.changed) come.push(now[j++]!);
    const pairs = reworded(gone, come);
    let from = 0;
    come.forEach((p, k) => {
      const was = pairs.get(k);
      if (was === undefined) return out.push({ then: null, now: p, at: p });
      for (const g of gone.slice(from, was)) out.push({ then: g, now: null, at: p });
      out.push({ then: gone[was]!, now: p, at: p });
      from = was + 1;
    });
    const after = now[j] ?? now[j - 1] ?? null;
    for (const g of gone.slice(from)) out.push({ then: g, now: null, at: after });
    if (i < before.length && !mine[i]!.changed) i++;
    if (j < now.length && !theirs[j]!.changed) j++;
  }

  // One taken out here and put in there, word for word, was moved.
  const moved = new Set<object>();
  for (const change of out) {
    if (!change.now || change.then) continue;
    const words = markedText(change.now);
    const was = out.find((c) => c.then && !c.now && !moved.has(c) && markedText(c.then) === words);
    if (!was) continue;
    moved.add(was);
    change.then = was.then;
  }
  const changes = out.filter((c) => !moved.has(c));
  if (changes.length > CHANGES_MAX) return null;
  return changes.map((c, n) => {
    const cell = cellNames(c.now ?? c.then!, c.now ? now : before);
    return {
      n: n + 1,
      before: c.then && flat(asItStands(c.then)),
      after: c.now && flat(asItStands(c.now)),
      ...(c.then && c.now && markedText(c.then) === markedText(c.now) ? { moved: true as const } : {}),
      label: c.now?.label ?? c.then?.label ?? null,
      at: c.at && link(c.at),
      then: c.then,
      now: c.now,
      ...(cell ? { cell } : {}),
    };
  });
}
