import { fullDate } from "../calendar/format";
import { dayRange } from "./requests";

/*
 * What's looked at in a file a client puts in, before anyone at the firm sees it: pages that can't be read, and dates that
 * aren't the ones asked for. No AI, and never a verdict: it's said to the client before they send, and to the firm, and
 * the file goes on either way.
 */

/** Pages looked at in one file. A longer one says so. */
export const UPLOAD_PAGES_CHECKED = 100;

export type UploadCheck =
  | { kind: "hard_to_read" | "blank"; pages: number[] }
  /** It has dates, and none is one asked for; `latest` is the last it has. */
  | { kind: "other_dates"; latest: string }
  /** Asked for by its dates, and none could be read in it: a photo, most often. */
  | { kind: "no_dates" }
  /** Only this many of its pages were looked at. */
  | { kind: "partly"; pages: number }
  /** It couldn't be looked at. */
  | { kind: "unchecked" };

/** Days as yyyy-mm-dd, the first and the last. */
export interface DaySpan {
  from: string;
  to: string;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const monthOf = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const iso = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/** Null for a day that isn't one, or a year nothing here is about. */
function day(year: number, month: number, date: number): DaySpan | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || date < 1 || date > daysIn(year, month)) return null;
  const at = iso(year, month, date);
  return { from: at, to: at };
}
/** "26" is 2026, and "85" is 1985. */
const fullYear = (written: string) => (written.length === 4 ? Number(written) : Number(written) + (Number(written) < 70 ? 2000 : 1900));

// No lookbehind: an older phone's browser can't read a page that has one.
const WRITTEN: [RegExp, (m: RegExpMatchArray) => DaySpan | null][] = [
  // 3/14/2026, 03-14-26: the month first, as American documents have it.
  [/(?:^|[^\d/-])(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-])/g, (m) => day(fullYear(m[4]!), Number(m[1]), Number(m[3]))],
  [/(?:^|[^\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (m) => day(Number(m[1]), Number(m[2]), Number(m[3]))],
  [new RegExp(`\\b${MONTH}\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s+(\\d{4})\\b`, "gi"), (m) => day(Number(m[3]), monthOf(m[1]!), Number(m[2]))],
  // 14 March 2026; and March 2026, which is the whole of it.
  [
    new RegExp(`(?:\\b(\\d{1,2})\\s+)?\\b${MONTH},?\\s+(\\d{4})\\b`, "gi"),
    (m) => {
      const [year, month] = [Number(m[3]), monthOf(m[2]!)];
      if (m[1]) return day(year, month, Number(m[1]));
      return day(year, month, 1) && { from: iso(year, month, 1), to: iso(year, month, daysIn(year, month)) };
    },
  ],
];

/** The dates written in a text, the way American documents write them. */
export function datesIn(text: string): DaySpan[] {
  return WRITTEN.flatMap(([pattern, read]) => [...text.matchAll(pattern)].flatMap((m) => read(m) ?? []));
}

/** A page as the verify service reads it. */
export interface CheckedPage {
  page_no: number;
  text: string;
  blank: boolean;
  hard_to_read?: boolean;
}

/** What to look at in a file, from the pages read of it and the dates it was asked to cover. */
export function uploadChecks(pages: readonly CheckedPage[], pageCount: number, asked: DaySpan | null): UploadCheck[] {
  const checks: UploadCheck[] = [];
  for (const kind of ["hard_to_read", "blank"] as const) {
    const found = pages.filter((p) => p[kind]).map((p) => p.page_no);
    if (found.length) checks.push({ kind, pages: found });
  }
  if (asked) {
    const dates = pages.flatMap((p) => datesIn(p.text));
    if (!dates.length) checks.push({ kind: "no_dates" });
    else if (!dates.some((d) => d.from <= asked.to && d.to >= asked.from)) checks.push({ kind: "other_dates", latest: dates.map((d) => d.to).sort().at(-1)! });
  }
  if (pageCount > pages.length) checks.push({ kind: "partly", pages: pages.length });
  return checks;
}

/** Whether to ask the client if a file covers the dates it was asked for: nothing read in it says so. */
export const asksWhatItCovers = (checks: readonly UploadCheck[]): boolean => checks.some((c) => c.kind === "no_dates" || c.kind === "other_dates" || c.kind === "unchecked");

/** "Page 2", "Pages 1 to 3 and 7". */
export function pageNumbers(pages: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const page of [...pages].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && page === run[1] + 1) run[1] = page;
    else runs.push([page, page]);
  }
  const words = runs.flatMap(([from, to]) => (to - from > 1 ? [`${from} to ${to}`] : to > from ? [`${from}`, `${to}`] : [`${from}`]));
  return `${pages.length === 1 ? "Page" : "Pages"} ${new Intl.ListFormat("en").format(words)}`;
}

/** A finding in words for each side; null where there's nothing for that side to do about it. */
export function checkWords(check: UploadCheck, side: "client" | "firm", asked: DaySpan | null): string | null {
  switch (check.kind) {
    case "hard_to_read":
      return `${pageNumbers(check.pages)} ${check.pages.length === 1 ? "looks" : "look"} too blurred, dark or faint to read.`;
    case "blank":
      return `${pageNumbers(check.pages)} ${check.pages.length === 1 ? "looks" : "look"} blank.`;
    case "other_dates":
      return `None of the dates in it ${asked ? `are from ${dayRange(asked.from, asked.to)}` : "are the ones asked for"}. The latest is ${fullDate(check.latest)}.`;
    case "no_dates":
      return side === "firm" ? "No dates could be read in it." : null;
    case "partly":
      return side === "firm" ? `Only its first ${check.pages} pages were checked.` : null;
    case "unchecked":
      return side === "firm" ? "It couldn't be checked. Look through it before you accept it." : null;
  }
}
