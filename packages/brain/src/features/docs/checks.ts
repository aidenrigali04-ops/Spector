import { reporterCitations } from "@spector/core";
import { NEEDED, type DocPassage, type DocPassageRun } from "@spector/core/docs";
import { quoteAppearsIn } from "../../guards";
import { writtenNumbers, type WrittenNumber } from "./numbers";

/** What's between quotation marks, defined terms and short phrases too, without the comma or period set inside them. */
export const quotesIn = (text: string): string[] =>
  [...text.matchAll(/["“]([^"”]+)["”]/g)].map((m) => m[1]!.trim().replace(/[\s,.;:]+$/, "")).filter(Boolean);

/** Before a unit, a number in words is the document's term. Elsewhere a small one is as often the answer's own count ("three ways to end it"). */
const MEASURED = /^[-‐‑\s]*(?:\(\d+\)\s*)?(?:(?:business|calendar|consecutive|successive|full|additional|further|more|contract|lease)[-\s]+)*(?:hours?|days?|weeks?|months?|years?|percent|per\s?cent|dollars?|cents?|%)(?!\p{L})/iu;
const measured = (n: WrittenNumber, text: string) => MEASURED.test(text.slice(n.end));
const isTerm = (n: WrittenNumber, text: string) => !n.words || n.value > 10 || measured(n, text);

/** "Section 4.2", "Sections 3 and 5", "§ 12(a)": the document's own numbering, not an amount. */
const REF = "\\d+(?:\\.\\d+)*(?:\\([a-z0-9]+\\))*";
const REFERENCE = new RegExp(`(?:\\b(?:sub)?(?:sections?|clauses?|paragraphs?|articles?|items?|parts?|exhibits?|schedules?|notes?|footnotes?)|§+|¶+)\\s*${REF}(?:(?:\\s*,\\s*(?:and\\s+|or\\s+)?|\\s+(?:and|or|to|through)\\s+|\\s*[-–]\\s*)${REF})*`, "gi");
const PLACE = /\d+(?:\.\d+)*/g;

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const MONTH = "(?<!\\p{L})(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?!\\p{L})\\.?";
const DAY = "(?<!\\d)\\d{1,2}(?:st|nd|rd|th)?(?![\\p{L}\\d])(?![.,:]\\d)";
/** More days of the same month: "8, 12 and 14", "14-16". A comma alone starts something else ("Dec 28, 3 motions"). */
const MORE = `(?:(?:\\s*,\\s*${DAY})*\\s*,?\\s+(?:and|or|to|through)\\s+${DAY}|\\s*[-–]\\s*${DAY})*`;
const DATE = new RegExp(
  `${MONTH}\\s+(${DAY}${MORE})|(${DAY})(?:\\s+day)?(?:\\s+of)?\\s+${MONTH}|(?<![\\d/])(\\d{1,2})/(\\d{1,2})(?=/(?:\\d{4}|\\d{2})(?!\\d))|(?<=(?<!\\d)\\d{4})-(\\d{2})-(\\d{2})(?!\\d)`,
  "giu",
);

interface WrittenDate {
  /** "6-5" for June 5, however it's written. */
  key: string;
  day: number;
  written: string;
}

/** The days a text names, whatever the year: "June 5", "Jan. 8 and 12", "the 5th day of June", 6/5/2027. `each` is told where. */
function datesIn(text: string, each?: (dates: WrittenDate[], written: string) => string): { dates: WrittenDate[]; rest: string } {
  const dates: WrittenDate[] = [];
  const rest = text.replace(DATE, (written: string, month: string | undefined, days: string | undefined, day: string | undefined, monthAfter: string | undefined, m1: string | undefined, d1: string | undefined, m2: string | undefined, d2: string | undefined) => {
    const name = month ?? monthAfter;
    // "may 5": the verb.
    if (name && !/^\p{Lu}/u.test(name)) return written;
    const m = name ? MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1 : Number(m1 ?? m2);
    const all = (days ?? day ?? d1 ?? d2)!.match(/\d+/g)!.map(Number);
    const found = all.map((d) => ({ key: `${m}-${d}`, day: d, written: all.length > 1 ? `${name} ${d}` : written.replace(/^-/, "") }));
    dates.push(...found);
    return each ? each(found, written) : written;
  });
  return { dates, rest };
}

/** The days a text names, each as "6-5" for June 5, whatever its year and however it's written. */
export const monthDays = (text: string): string[] => datesIn(text).dates.map((d) => d.key);

const says = /\b(?:suggest|propos|redlin|tracked|would (?:be|become|change|add|raise|lower|replace))/i;
const flat = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** A passage's words and footnotes as they stand, or as they'd be with every suggestion in. */
const reads = (p: DocPassage, without: DocPassageRun["change"]) => [p.runs, ...p.notes].map((runs) => runs.filter((r) => r.change !== without).map((r) => r.text).join(""));

interface CheckedBy {
  suggested?: boolean;
  today?: string;
  counts?: boolean;
}

/**
 * What a point says that the passages it names don't, as it's written: days ("June 5"), numbers in figures or in words,
 * places in the document ("Section 9"), and quoted words. Words only suggested count when the point says they're
 * suggested, or always with `suggested`. `all` is the whole document, for its numbering and its headings. `today` is a
 * day anyone may name, and its number no reason for another. `counts`: a small number in words counts anywhere.
 */
export function notInPassages(point: string, passages: readonly DocPassage[], all: readonly DocPassage[] = passages, { suggested = false, today = "", counts = false }: CheckedBy = {}): string[] {
  const readings = passages.flatMap((p) => [...reads(p, "added"), ...(suggested || says.test(point) ? reads(p, "removed") : [])]);
  const days = new Set([...readings, today].flatMap((r) => datesIn(r).dates.map((d) => d.key)));
  const numbers = new Set([...readings.flatMap((r) => writtenNumbers(r)), ...writtenNumbers(datesIn(today, (_, written) => " ".repeat(written.length)).rest)].map((n) => n.value));
  const places = new Set([...all.flatMap((p) => (p.label ? [p.label] : [])), ...readings].flatMap((s) => s.match(PLACE) ?? []));
  const headings = new Set(all.filter((p) => p.kind === "heading").map((p) => flat(p.text)));

  const missing: string[] = [];
  // Its places first, blanked where they stood so that what follows still reads the same.
  const placed = point.replace(REFERENCE, (reference) => {
    missing.push(...(reference.match(new RegExp(REF, "g")) ?? []).filter((ref) => !places.has(ref.match(PLACE)![0])));
    return " ".repeat(reference.length);
  });
  // Then its days: the right number in the wrong month is another day.
  const { rest } = datesIn(placed, (dates, written) => {
    missing.push(...dates.filter((d) => !days.has(d.key)).map((d) => d.written));
    return " ".repeat(written.length);
  });
  missing.push(...writtenNumbers(rest).filter((n) => (counts ? n.value !== 1 || !n.words || measured(n, rest) : isTerm(n, rest)) && !numbers.has(n.value)).map((n) => n.written));
  for (const quote of quotesIn(point)) {
    const parts = quote.split(/\s*(?:\.\.\.|…)\s*/).filter(Boolean);
    if (headings.has(flat(quote)) || parts.every((part) => readings.some((r) => quoteAppearsIn(r, part)))) continue;
    missing.push(`“${quote}”`);
  }
  return [...new Set(missing)];
}

/** Where new text names a term it defines ("a late charge (the “Late Charge”)", "“Goods” means"): its own words, quoted from nowhere. */
const TERM = "[\"“]\\p{Lu}[^\"”]{0,60}[\"”]";
const DEFINES = new RegExp(`\\((?:[\\p{L},]+\\s+){0,4}${TERM}(?:,?\\s+(?:and|or)\\s+(?:the\\s+)?${TERM})*\\)|${TERM}(?=,?\\s+(?:means?|shall mean|has the meaning|refers to|includes)(?!\\p{L}))`, "gu");

/**
 * What new text for a document says that none of its `sources` do: days, numbers, places, quoted words and citations.
 * A blank says what's missing in its own words, and a term it defines is its own. `all` is everything that was given.
 */
export function unbacked(words: string, sources: readonly DocPassage[], all: readonly DocPassage[], by: Pick<CheckedBy, "today" | "counts"> = {}): string[] {
  const said = words.replace(NEEDED, " ").replace(DEFINES, (term) => term.replace(/["“”]/g, " "));
  const cited = sources.flatMap((p) => reporterCitations([...p.runs, ...p.notes.flat()].map((r) => r.text).join("")));
  // What's only suggested was read too, and is often what this same person had written a moment ago.
  return [...new Set([...notInPassages(said, sources, all, { ...by, suggested: true }), ...reporterCitations(said).filter((c) => !cited.includes(c))])];
}

/** The numbers, days and quoted words of `a` that `b` doesn't have, as they're written: what a rewrite lost, or the other way round added. */
export function notIn(a: string, b: string): string[] {
  const numbers = new Set(writtenNumbers(b).map((n) => n.value));
  const days = new Set(datesIn(b).dates.map((d) => d.key));
  const quoted = new Set(quotesIn(b));
  return [
    ...new Set([
      // "One" is as often a pronoun.
      ...writtenNumbers(a).filter((n) => (!n.words || n.value !== 1 || measured(n, a)) && !numbers.has(n.value)).map((n) => n.written),
      // The same number in another month.
      ...datesIn(a).dates.filter((d) => !days.has(d.key) && numbers.has(d.day)).map((d) => d.written),
      ...quotesIn(a).filter((q) => !quoted.has(q)).map((q) => `“${q}”`),
    ]),
  ];
}
