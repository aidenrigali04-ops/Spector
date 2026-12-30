/*
 * The dates written in a scheduling order or a letter, each with its place and the sentence it's in (Calendar's AI, part
 * 2). Code finds them, so none is made up and none is passed over in silence; what each is for is Spector's to say. What
 * a person has to settle is said with the date: a year or a day that isn't written, a day the month doesn't have, or a
 * weekday that isn't that day's.
 */

export type DateDoubt = "no_year" | "no_day" | "no_such_day" | "other_weekday";

export interface WrittenDay {
  /** Where it's written in its text. */
  start: number;
  end: number;
  /** yyyy-mm-dd. With "no_year" it's the next such day after the document's own date; null when no day can be told. */
  date: string | null;
  doubt: DateDoubt | null;
}

export interface DocumentDay extends WrittenDay {
  pageNo: number;
  /** The date as the page has it. */
  written: string;
  /** The sentence, or the line, it's in: a place in the page's text, and its words as the page has them. */
  sentence: { start: number; end: number; text: string };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(?<month>jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\\p{L})\\.?";
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const WEEKDAY = "(?:(?<weekday>mon|tues?|wed(?:nes)?|thur?s?|fri|sat(?:ur)?|sun)(?:day)?(?!\\p{L})\\.?,?\\s{1,4}(?:the\\s{1,4})?)?";
const YEAR = "(?<year>(?:19|20)\\d{2}(?!\\d)|['’]\\d{2}(?!\\d))";
const DAY = "\\d{1,2}(?:st|nd|rd|th)?(?![\\p{L}\\d:%])";
/** What may stand between two days of one month, and what has to follow a second day for it to be one. */
const [BETWEEN, AFTER] = ["\\s{0,4}(?:,\\s{0,4}(?:and\\s{1,4}|or\\s{1,4})?|and\\s{1,4}|&\\s{0,4}|or\\s{1,4}|to\\s{1,4}|through\\s{1,4}|[-–—]\\s{0,4})", "(?=\\s{0,4}(?:[,;.)&–—-]|$|\\n|(?:19|20)\\d{2}|(?:and|or|to|through|at|in|before)(?!\\p{L})))"];
const NOT_A_TIME = "(?!\\s{0,4}(?:[ap]\\.?\\s?m(?!\\p{L})|o['’]clock|days?(?!\\p{L})|hours?(?!\\p{L})|\\.\\d|/\\d))";

/** What may stand between a day and its year. No run of spaces is read without a limit: a page can be all spaces. */
const THEN = "[\\s,]{0,5}(?:in\\s{1,4}|of\\s{1,4})?";
const START = "(?<![\\p{L}\\d])";
const PATTERNS = {
  /** March 4, 2027; Mar. 4; March 4 and 11, 2027; March 4–6. */
  monthFirst: new RegExp(`${START}${WEEKDAY}${MONTH}\\s{0,4}(?<days>${DAY}${NOT_A_TIME}(?:${BETWEEN}${DAY}${NOT_A_TIME}${AFTER}){0,9})(?:${THEN}${YEAR})?`, "giu"),
  /** 4 March 2027; the 4th day of March, 2027. */
  dayFirst: new RegExp(`${START}${WEEKDAY}(?<days>\\d{1,2}(?:st|nd|rd|th)?)\\s{1,4}(?<of>(?:day\\s{1,4})?of\\s{1,4})?${MONTH}(?:${THEN}${YEAR})?`, "giu"),
  /** March 2027, with no day. */
  monthOnly: new RegExp(`${START}${MONTH}[\\s,]{1,5}(?:of\\s{1,4})?${YEAR}`, "giu"),
  /** 3/4/2027, 03-04-27: the month first, as American documents have it. */
  figures: /(?<![\d/-])(?<m>\d{1,2})(?<by>[/-])(?<d>\d{1,2})\k<by>(?<year>(?:19|20)\d{2}|\d{2})(?![\d/-])/gu,
  iso: /(?<![\d-])(?<year>(?:19|20)\d{2})-(?<m>\d{2})-(?<d>\d{2})(?![\d-])/gu,
  /** "by 1/15", where nothing but a date would stand. */
  short: /(?<=(?<!\p{L})(?:by|on|before|until|due|through|dated)\s+)(?<m>\d{1,2})\/(?<d>\d{1,2})(?![\d/])(?!\s*(?:of|%|"|inch|cup))/giu,
};

const fullYear = (written: string) => (written.length === 4 ? Number(written) : 2000 + Number(written.replace(/\D/g, "")));
const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;

interface Found {
  start: number;
  end: number;
  month: number;
  day: number | null;
  year: number | null;
  weekday: string | null;
}

/** Every date written in a text, in the order they stand. */
function found(text: string): Found[] {
  const all: Found[] = [];
  const free = (start: number, end: number) => !all.some((f) => start < f.end && end > f.start);
  const add = (m: RegExpMatchArray, f: Omit<Found, "start" | "end">, start = m.index!, end = m.index! + m[0].length) => {
    // The full stop after a month may be the sentence's own.
    const last = text[end - 1] === "." ? end - 1 : end;
    if (free(start, last)) all.push({ start, end: last, ...f });
  };
  for (const m of text.matchAll(PATTERNS.iso)) add(m, { month: Number(m.groups!.m), day: Number(m.groups!.d), year: Number(m.groups!.year), weekday: null });
  for (const m of text.matchAll(PATTERNS.figures)) add(m, { month: Number(m.groups!.m), day: Number(m.groups!.d), year: fullYear(m.groups!.year!), weekday: null });
  const monthAt = (g: Record<string, string | undefined>) => MONTHS.indexOf(g.month!.slice(0, 3).toLowerCase()) + 1;
  // "may 4 of them" and "march 4 miles" are no dates: without a year, a month has its capital.
  const named = (g: Record<string, string | undefined>) => g.year !== undefined || /^\p{Lu}/u.test(g.month!);
  for (const m of text.matchAll(PATTERNS.monthFirst)) {
    const g = m.groups!;
    if (!named(g)) continue;
    const [month, year, weekday] = [monthAt(g), g.year ? fullYear(g.year) : null, g.weekday?.slice(0, 3).toLowerCase() ?? null];
    const from = m.index + m[0].indexOf(g.days!, m[0].search(new RegExp(g.month!, "i")) + g.month!.length);
    const days = [...g.days!.matchAll(/\d{1,2}(?:st|nd|rd|th)?/giu)];
    // The first has the month beside it, and the last the year; one between them is its own figure.
    days.forEach((d, i) =>
      add(m, { month, day: Number.parseInt(d[0], 10), year, weekday: i ? null : weekday }, i ? from + d.index : m.index, i === days.length - 1 ? m.index + m[0].length : from + d.index + d[0].length),
    );
  }
  for (const m of text.matchAll(PATTERNS.dayFirst)) {
    const g = m.groups!;
    // "Rule 4 May apply": without a year it has to say it's a day.
    if (named(g) && (g.year || g.of || /\p{L}/u.test(g.days!))) add(m, { month: monthAt(g), day: Number.parseInt(g.days!, 10), year: g.year ? fullYear(g.year) : null, weekday: g.weekday?.slice(0, 3).toLowerCase() ?? null });
  }
  for (const m of text.matchAll(PATTERNS.monthOnly)) add(m, { month: monthAt(m.groups!), day: null, year: fullYear(m.groups!.year!), weekday: null });
  for (const m of text.matchAll(PATTERNS.short)) if (Number(m.groups!.m) >= 1 && Number(m.groups!.m) <= 12 && Number(m.groups!.d) >= 1) add(m, { month: Number(m.groups!.m), day: Number(m.groups!.d), year: null, weekday: null });
  all.sort((a, b) => a.start - b.start);
  // "December 28 to January 4, 2027" and "March 4 and April 6, 2027": the year is said once, after the last.
  for (let i = all.length - 2; i >= 0; i--) {
    const [f, next] = [all[i]!, all[i + 1]!];
    if (f.year === null && next.year !== null && /^\s*(?:,|and|&|or|to|through|until|[-–—]|,\s*(?:and|or))\s*$/iu.test(text.slice(f.end, next.start))) f.year = f.month > next.month ? next.year - 1 : next.year;
  }
  return all;
}

/** The next such day on or after another: the year a letter of December means by "January 15". */
function nextOn(month: number, day: number, after: string): string | null {
  const year = Number(after.slice(0, 4));
  for (let y = year; y < year + 9; y++) if (day >= 1 && day <= daysIn(y, month) && iso(y, month, day) >= after) return iso(y, month, day);
  return null;
}

function settled({ month, day, year, weekday }: Found, after: string): Pick<WrittenDay, "date" | "doubt"> {
  if (day === null) return { date: null, doubt: "no_day" };
  if (year === null) {
    const date = nextOn(month, day, after);
    return { date, doubt: date ? "no_year" : "no_such_day" };
  }
  if (month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) return { date: null, doubt: "no_such_day" };
  const date = iso(year, month, day);
  return { date, doubt: weekday && weekday !== weekdayOf(date) ? "other_weekday" : null };
}

/** The dates in a text. `after` is the day a date with no year comes after. */
export const datesWritten = (text: string, after: string): WrittenDay[] => found(text).map((f) => ({ start: f.start, end: f.end, ...settled(f, after) }));

/** What ends in a full stop and no sentence: "a.m.", "No. 4", "Mar. 4", "Smith v. Jones", "J. Lee". */
const SHORT_FORM = /(?:(?<!\p{L})(?:[ap]\.m|no|nos|sec|secs|art|para|ex|exs|mr|mrs|ms|dr|hon|jr|sr|st|v|vs|inc|co|corp|ltd|dept|fed|civ|crim|app|r|p|cf|e\.g|i\.e|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|mon|tues?|wed|thur?s?|fri|sat|sun|\p{Lu}))$/iu;
const HOUR = /(?:\bat\s+)?\b\d{1,2}(?::\d{2})?\s?[ap]\.?\s?m\b\.?|\bnoon\b/giu;
const SENTENCE_MOST = 400;

/** The sentence a place in a page is in. A line of a table or a list stands alone, with the line above when it's a date and little else. */
export function sentenceAt(text: string, start: number, end: number): { start: number; end: number } {
  const ends = (at: number) => /[.!?;]/.test(text[at]!) && /^["”’)\]]*(?:\s|$)/.test(text.slice(at + 1, at + 6)) && !(text[at] === "." && SHORT_FORM.test(text.slice(Math.max(0, at - 12), at)));
  // A line goes on unless an empty line, a list's item or a heading's end is beside the break, or it was short and the next starts afresh.
  const breaks = (at: number) => text[at] === "\n" && (/^\s*(?:\n|\(?(?:\d{1,2}|[a-z]|[ivx]{1,4})[.)]\s|[-•*]\s)/i.test(text.slice(at + 1, at + 12)) || /[\n:]\s*$/.test(text.slice(Math.max(0, at - 3), at)) || (lineOf(at - 1) < 45 && !/^\s*\p{Ll}/u.test(text.slice(at + 1, at + 12))));
  const lineOf = (at: number) => {
    const from = text.lastIndexOf("\n", at) + 1;
    const to = text.indexOf("\n", from);
    return (to < 0 ? text.length : to) - from;
  };
  let [from, to] = [start, end];
  while (from > 0 && !ends(from - 1) && !breaks(from - 1) && start - from < SENTENCE_MOST) from--;
  while (to < text.length && !ends(to - 1) && !breaks(to) && to - start < SENTENCE_MOST) to++;
  // A date alone on its line, or with its hour, is what the line above is about.
  if (`${text.slice(from, start)}${text.slice(end, to)}`.replace(HOUR, "").trim().length < 4 && from > 0) {
    const above = text.slice(0, from).trimEnd();
    from = Math.max(above.lastIndexOf("\n") + 1, from - SENTENCE_MOST);
  }
  while (from < start && /\s/.test(text[from]!)) from++;
  while (to > end && /\s/.test(text[to - 1]!)) to--;
  return { start: from, end: to };
}

/** The most dates one document lists. */
export const DOCUMENT_DATES_MAX = 80;

/**
 * Every date in a document's pages, in order. One with no year is put after the document's own date, which is the first
 * it writes in full that isn't still to come, or after today when it has none.
 */
export function documentDates(pages: readonly { pageNo: number; text: string }[], today: string): DocumentDay[] {
  const own = pages.flatMap((p) => datesWritten(p.text, today)).find((d) => d.date && d.date <= today && d.doubt !== "no_year")?.date ?? today;
  return pages.flatMap(({ pageNo, text }) =>
    datesWritten(text, own).map((d) => {
      const s = sentenceAt(text, d.start, d.end);
      return { ...d, pageNo, written: text.slice(d.start, d.end).replace(/\s+/g, " "), sentence: { ...s, text: text.slice(s.start, s.end) } };
    }),
  );
}
