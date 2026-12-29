import { compareLines } from "./compare";
import type { DocPassage, PassageLink } from "./passages";

/*
 * Findings in a document (Slice 8, Task 38): its defined terms, its dates, and what changed since an earlier version.
 * The model names things and says what they are; what can be counted or read is counted and read here, from the text:
 * where a term is defined and how often it's used, which day a written date is, and which paragraphs changed.
 */

export const FINDING_KINDS = ["terms", "dates", "changes"] as const;
export type FindingKind = (typeof FINDING_KINDS)[number];

/** The most of each that one answer lists. */
export const TERMS_MAX = 80;
export const DATES_MAX = 80;
/** The most changed paragraphs one comparison reads. */
export const CHANGES_MAX = 150;

/** A term the document defines. */
export interface TermFinding {
  term: string;
  /** What it means, in a few words. */
  meaning: string;
  defined: PassageLink[];
  /** How often the text uses it, where it's defined not counted. */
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
  | { status: "terms"; terms: TermFinding[]; loose: LooseTerm[] }
  | { status: "dates"; dates: DateFinding[] }
  | { status: "changes"; points: ChangeFinding[]; /** Changed paragraphs no point is about. */ rest: DocChange[] }
  /** Nothing of the kind in it; for changes, the text is the same. */
  | { status: "none" }
  | { status: "empty" }
  | { status: "too_long" }
  /** An answer came back, and nothing in it held up against the text. */
  | { status: "unbacked" }
  | { status: "refused" };

const link = ({ index, label, text }: PassageLink): PassageLink => ({ index, label, text });
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const plain = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

/* ───────────────────────────── terms ───────────────────────────── */

/** The term as it's written in the text: whole words, any spacing, its possessive and simple plural too. */
const termPattern = (term: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${flat(term).split(" ").map(plain).join("\\s+")}(?:e?s)?(?:['’]s?)?(?![\\p{L}\\p{N}])`, "gu");

const MEANS = "(?:\\s*,)?\\s+(?:(?:shall|will)\\s+)?(?:means?|have|has|refers?\\s+to|includes?|is\\s+defined)\\b";

/**
 * Whether `text` defines `term`: the term in quotation marks, and then "means" or the like, or inside brackets, as in
 * (the "Lease") and (together, "Rent"). A quoted word on its own doesn't define anything.
 */
export function definesTerm(text: string, term: string): boolean {
  const quoted = `["“]${flat(term).split(" ").map(plain).join("\\s+")}[,.]?["”]`;
  return new RegExp(`${quoted}${MEANS}`, "u").test(text) || new RegExp(`\\([^()]{0,120}${quoted}[^()]{0,120}\\)`, "u").test(text);
}

/** How often the text uses `term`, not counting the place each of `defined` defines it. */
export function usesOf(term: string, passages: readonly DocPassage[], defined: readonly PassageLink[]): number {
  const pattern = termPattern(term);
  const at = new Set(defined.map((d) => d.index));
  return passages.reduce((n, p) => {
    const words = [p.text, ...p.notes.map((note) => note.map((r) => r.text).join(""))].join("\n");
    return n + Math.max(0, (words.match(pattern)?.length ?? 0) - (at.has(p.index) ? 1 : 0));
  }, 0);
}

/** Where the text uses `term`, in order. */
export const placesOf = (term: string, passages: readonly DocPassage[]): PassageLink[] => {
  const pattern = termPattern(term);
  return passages.filter((p) => p.text.search(pattern) >= 0).map(link);
};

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

/** The days written in `text` with their year, in order, as YYYY-MM-DD. One that isn't in the calendar is left out. */
export function writtenDays(text: string): string[] {
  const found: { at: number; day: string }[] = [];
  for (const { form, read } of FORMS)
    for (const m of text.matchAll(form)) {
      const [y, mon, d] = read(m as RegExpExecArray);
      const month = /^\d/.test(mon) ? Number(mon) : MONTHS.findIndex((name) => name.startsWith(mon.toLowerCase().slice(0, 3))) + 1;
      const at = new Date(Date.UTC(Number(y), month - 1, Number(d)));
      if (at.getUTCMonth() !== month - 1 || at.getUTCDate() !== Number(d)) continue;
      found.push({ at: m.index, day: at.toISOString().slice(0, 10) });
    }
  return found.sort((a, b) => a.at - b.at).map((f) => f.day);
}

/* ───────────────────────────── changes ───────────────────────────── */

/** One paragraph that isn't as it was. `at` is where to look in the document now: for one taken out, what's after it. */
export interface DocChange {
  n: number;
  before: string | null;
  after: string | null;
  /** The number printed beside it, now or before. */
  label: string | null;
  at: PassageLink | null;
}

const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** Whether two paragraphs are one, reworded: they share at least half of the shorter one's words. */
const sameParagraph = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared > 0 && shared * 2 >= Math.min(x.size, y.size);
};

/** The paragraphs that changed from `before` to `now`, in the order of the document now. */
export function changesBetween(before: readonly DocPassage[], now: readonly DocPassage[]): DocChange[] {
  const lines = (passages: readonly DocPassage[]) => passages.map((p) => flat([p.text, ...p.notes.map((n) => n.map((r) => r.text).join(""))].join(" "))).join("\n");
  if (!before.length && !now.length) return [];
  const { mine, theirs, same } = compareLines(lines(before), lines(now));
  if (same) return [];
  const out: Omit<DocChange, "n">[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < now.length) {
    const gone: DocPassage[] = [];
    const come: DocPassage[] = [];
    while (i < before.length && mine[i]!.changed) gone.push(before[i++]!);
    while (j < now.length && theirs[j]!.changed) come.push(now[j++]!);
    // Within one stretch, each new paragraph goes with the first old one it rewords, in order.
    let from = 0;
    const next = now[j];
    for (const p of come) {
      const k = gone.findIndex((g, at) => at >= from && sameParagraph(g.text, p.text));
      if (k >= 0) {
        for (const g of gone.slice(from, k)) out.push({ before: g.text, after: null, label: g.label, at: link(p) });
        out.push({ before: gone[k]!.text, after: p.text, label: p.label ?? gone[k]!.label, at: link(p) });
        from = k + 1;
      } else out.push({ before: null, after: p.text, label: p.label, at: link(p) });
    }
    const after = next ?? now[j - 1];
    for (const g of gone.slice(from)) out.push({ before: g.text, after: null, label: g.label, at: after ? link(after) : null });
    if (i < before.length && !mine[i]!.changed) i++;
    if (j < now.length && !theirs[j]!.changed) j++;
  }
  return out.map((c, n) => ({ n: n + 1, ...c }));
}
