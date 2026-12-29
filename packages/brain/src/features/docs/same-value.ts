import { writtenDays, type RecordValue } from "@spector/core/docs";
import { monthDays } from "./checks";
import { writtenNumbers } from "./numbers";

/**
 * Whether what a document says and what a record says are the same amount, date, time or name, however each writes it:
 * "Fourteen Thousand Eight Hundred Dollars ($14,800)" and "$14,800.00" are. Null when code can't tell, because one of
 * them has no such value or has two: then nothing is said of them.
 */
export function sameValue(kind: RecordValue, words: string, says: string): boolean | null {
  if (kind === "amount") return sameAmount(words, says);
  if (kind === "date") return sameDay(words, says);
  if (kind === "time") return sameTime(words, says);
  return sameName(words, says);
}

const COMPANY = "(?:inc|incorporated|corp|corporation|co|company|ltd|limited|l\\.?l\\.?c|l\\.?l\\.?p|l\\.?p|p\\.?l\\.?l\\.?c|p\\.?c|plc)";
/** What a value goes on with, right after words that stop short of it: a year, "million", "business days", "LLC". */
const GOES_ON: Record<RecordValue, RegExp> = {
  amount: /^(?:\s+(?:hundred|thousand|million|billion)(?!\p{L}))?(?:\s?%|(?:\s*\(\d+%?\))?[\s-]+(?:(?:business|working|calendar|consecutive|successive|full|additional|further|more)[\s-]+)*(?:hours?|days?|weeks?|months?|years?|percent|dollars?)(?!\p{L}))?/iu,
  date: /^,?\s+\d{4}(?!\d)/,
  time: /^(?::\d{2})?\s*(?:[ap]\.?\s?m\b\.?)/iu,
  name: new RegExp(`^,?\\s+${COMPANY}(?!\\p{L})\\.?`, "iu"),
};

/**
 * The value `words` are in `text`, whole, or null where the text doesn't have it. "4,800" isn't in "$14,800", and
 * "June 5" out of "June 5, 2027" is June 5, 2027: a copy that stops short would be the same as another year's.
 */
export function wholeIn(text: string, words: string, kind: RecordValue): string | null {
  for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + 1)) {
    const [before, after] = [text.slice(0, at), text.slice(at + words.length)];
    if (/^[\p{L}\p{N}]/u.test(words) && /(?:[\p{L}\p{N}]|\d[.,:/])$/u.test(before)) continue;
    if (/[\p{L}\p{N}]$/u.test(words) && /^(?:[\p{L}\p{N}]|[.,/]\d)/u.test(after)) continue;
    return words + (GOES_ON[kind].exec(after)?.[0] ?? "");
  }
  return null;
}

const only = <T>(all: readonly T[]): T | null => (new Set(all).size === 1 ? all[0]! : null);

/* ───────────────────────────── amounts ───────────────────────────── */

const DOLLARS = /^\s*(?:\([^)]*\)\s*)?(?:u\.?s\.?\s+)?dollars?\b/iu;
const UNIT = /^[)\s-]*(?:\(\d+\)[\s-]*)?((?:(?:business|working|calendar|consecutive|successive|full|additional|further|more)[-\s]+)*)(hours?|days?|weeks?|months?|years?|percent|per\s?cent|%)(?!\p{L})/iu;
/** Each unit as one that others are counted in: a year is twelve months, and a month is no number of days. */
const IN: Record<string, [string, number]> = { hour: ["hour", 1], day: ["day", 1], week: ["day", 7], month: ["month", 1], year: ["month", 12] };

interface Measure {
  /** "$", "%", "hour", "day", "business day", "month", or "" for a bare number. */
  unit: string;
  value: number;
}

function measures(text: string): Measure[] {
  const plain = text.replace(/[‐‑]/g, "-").replace(/\s+and\s+(?:no|00|xx)\/100(?!\d)/gi, "");
  const all = writtenNumbers(plain).map((n): Measure => {
    const before = plain.slice(0, n.end - n.written.length);
    const after = plain.slice(n.end);
    if (/(?:\$|\busd)\s*$/i.test(before) || DOLLARS.test(after)) return { unit: "$", value: n.value };
    const unit = UNIT.exec(after);
    if (!unit) return { unit: "", value: n.value };
    const word = unit[2]!.toLowerCase().replace(/s$/, "");
    if (!IN[word]) return { unit: "%", value: n.value };
    const [base, by] = IN[word];
    return { unit: base === "day" && /business|working/i.test(unit[1]!) ? "business day" : base, value: n.value * by };
  });
  // "Thirty days after the first notice" is about the thirty days.
  const counted = all.filter((m) => m.unit);
  return counted.length ? counted : all;
}

function sameAmount(words: string, says: string): boolean | null {
  const sides = [measures(words), measures(says)] as const;
  // Money is what's compared where both have it: "$1,500 within ten days".
  const money = sides.map((s) => s.filter((m) => m.unit === "$"));
  const [a, b] = (money[0]!.length && money[1]!.length ? money : sides).map((s) => only(s.map((m) => `${m.unit}|${m.value}`))?.split("|"));
  if (!a || !b) return null;
  const [days, bare] = [new Set(["day", "business day"]), !a[0] || !b[0]];
  // Ten days and ten business days aren't the same, and thirty days and one month can't be told.
  if (a[0] !== b[0] && !bare && !(days.has(a[0]!) && days.has(b[0]!))) return null;
  return a[1] === b[1] && (bare || a[0] === b[0]);
}

/* ───────────────────────────── dates and times ───────────────────────────── */

function sameDay(words: string, says: string): boolean | null {
  const [x, y] = [monthDays(words), monthDays(says)].map(only);
  if (!x || !y) return null;
  const [a, b] = [writtenDays(words), writtenDays(says)].map(only);
  // One without its year is compared by its month and day.
  return a && b ? a === b : x === y;
}

const TIME = /(?<![\d:$.,])(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b|\b(noon|midnight)\b/giu;
const minutes = (text: string) =>
  [...text.matchAll(TIME)].map((m) => (m[4] ? (m[4].toLowerCase() === "noon" ? 720 : 0) : (Number(m[1]) % 12) * 60 + Number(m[2] ?? 0) + (m[3]!.toLowerCase() === "p" ? 720 : 0)));

function sameTime(words: string, says: string): boolean | null {
  const [a, b] = [only(minutes(words)), only(minutes(says))];
  return a === null || b === null ? null : a === b;
}

/* ───────────────────────────── names ───────────────────────────── */

const TITLES = new Set("mr mrs ms mx dr prof hon honorable judge justice esq the".split(" "));
/** What kind of company it is, each written one way. */
const FORMS: Record<string, string> = {
  inc: "inc", incorporated: "inc", corp: "corp", corporation: "corp", co: "co", company: "co", ltd: "ltd", limited: "ltd",
  llc: "llc", llp: "llp", lp: "lp", pllc: "pllc", pc: "pc", pa: "pa", plc: "plc", gmbh: "gmbh",
};

function nameParts(name: string): { base: string[]; form: string | null } {
  const plain = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]s?(?!\p{L})/gu, "")
    .replace(/&/g, " and ")
    // L.L.C. and U.S., and not the initials in "D. W. Whitfield".
    .replace(/\b(?:\p{L}\.\s?){2,}/gu, (m) => {
      const joined = m.replace(/[.\s]/g, "");
      return FORMS[joined] || joined === "us" ? `${joined} ` : m;
    })
    .replace(/\blimited liability company\b/g, "llc")
    .replace(/\blimited liability partnership\b/g, "llp")
    .replace(/\blimited partnership\b/g, "lp");
  const all = (plain.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !TITLES.has(w));
  const last = all.at(-1);
  const form = all.length > 1 && last && FORMS[last] ? FORMS[last]! : null;
  return { base: form ? all.slice(0, -1) : all, form };
}

/** Whether `short` is `long` with words left out, or cut to an initial: "Whitfield", "D. Whitfield". */
const shortOf = (short: readonly string[], long: readonly string[]) => {
  let at = 0;
  for (const word of short) {
    while (at < long.length && !(long[at] === word || (word.length === 1 && long[at]!.startsWith(word)) || (long[at]!.length === 1 && word.startsWith(long[at]!)))) at++;
    if (at++ >= long.length) return false;
  }
  return true;
};

function sameName(words: string, says: string): boolean | null {
  const [a, b] = [nameParts(words), nameParts(says)];
  if (!a.base.length || !b.base.length) return null;
  // Bellhaven Inc. and Bellhaven LLC are two companies. Where one leaves it out, it may be either.
  if (a.form && b.form && a.form !== b.form) return false;
  return a.base.length <= b.base.length ? shortOf(a.base, b.base) : shortOf(b.base, a.base);
}
