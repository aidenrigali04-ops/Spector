import { addDays } from "@spector/core";
import { MONTHS, WEEKDAYS } from "./words";

/*
 * Days and times in a sentence: "Friday at 10", "tomorrow, 2pm", "January 5". Read against the member's own clock, and
 * looking ahead, so a time alone or a day alone is only taken where the sentence books something: "we filed it on
 * Monday" was last Monday, and stays as it was typed.
 */

export interface Now {
  /** Today where the member is, YYYY-MM-DD. */
  date: string;
  /** HH:MM */
  time: string;
}

export interface DateFound {
  from: number;
  to: number;
  date: string;
  time: string | null;
}

export interface DateReading {
  now: Now;
  /** The sentence books something: a day alone, or a time alone, means a date. */
  plans: boolean;
  caret: number;
  settled: boolean;
  dismissed: ReadonlySet<string>;
}

const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));
const MONTH = `(?:${MONTHS.join("|")}|${SHORT_MONTHS.join("|")}|sept)\\.?`;
const WEEKDAY = `(?:${WEEKDAYS.join("|")}|mon|tues?|wed|thu(?:rs?)?|fri)\\.?`;
const DAY_NUMBER = "(?:3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?";
const YEAR = "(?:,? (?:20\\d\\d))?";
const DAY = [
  "(?<today>today|tonight)",
  "(?<tomorrow>tomorrow|tmrw|tmr)",
  `(?:(?<which>next|this|coming) )?(?<weekday>${WEEKDAY})(?:,? (?<wm>${MONTH}) (?<wd>${DAY_NUMBER})(?<wy>${YEAR}))?`,
  `(?<month>${MONTH}) (?<day>${DAY_NUMBER})(?<year>${YEAR})`,
  `(?<iso>20\\d\\d-\\d\\d-\\d\\d)`,
  `(?<slash>(?:1[0-2]|0?[1-9])/(?:3[01]|[12]\\d|0?[1-9])(?:/(?:20)?\\d\\d)?)`,
].join("|");
const CLOCK = "(?<noon>noon)|(?<h>2[0-3]|1\\d|0?\\d)(?::(?<m>[0-5]\\d))?(?:(?<half> ?[ap]\\.?m\\.?|[ap])(?![\\p{L}\\p{N}]))?";
const named = (source: string, suffix: string) => source.replace(/\(\?<(\w+)>/g, (_, name: string) => `(?<${name}${suffix}>`);

/** A day, then maybe a time: "Friday at 10". */
const DAY_FIRST = new RegExp(`(?<![\\p{L}\\p{N}/:.$§-])(?:${DAY})(?:(?<gap>,? at |,? @ ?|, | )(?:${CLOCK}))?(?![\\p{L}\\p{N}]|[:/-]\\d)`, "giu");
/** A time, then maybe a day: "10am Friday", "at 2 on Friday". */
const TIME_FIRST = new RegExp(`(?<![\\p{L}\\p{N}/:.$§-])(?<at>at |@ ?)?(?:${named(CLOCK, "1")})(?:,? (?:on )?(?:${named(DAY, "1")}))?(?![\\p{L}\\p{N}]|[:/%-]\\d|\\.\\d|%)`, "giu");

const pad = (n: number) => String(n).padStart(2, "0");
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const isDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
};
const monthOf = (word: string) => SHORT_MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

/** The clock time the words mean: 8 to 11 is the morning and 12 to 7 the afternoon when nobody says. */
function timeOf(g: Record<string, string | undefined>, suffix: string): string | null {
  if (g[`noon${suffix}`]) return "12:00";
  const hour = g[`h${suffix}`];
  if (hour === undefined) return null;
  let h = Number(hour);
  const half = g[`half${suffix}`]?.trim()[0]?.toLowerCase();
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === "p" ? 12 : 0);
  } else if (h >= 1 && h <= 7 && !hour.startsWith("0")) h += 12;
  return `${pad(h)}:${g[`m${suffix}`] ?? "00"}`;
}

/** The day the words mean, looking ahead: a month and day already gone this year is next year's. */
function dayOf(g: Record<string, string | undefined>, suffix: string, today: string): string | null {
  const at = (key: string) => g[`${key}${suffix}`];
  const year = Number(today.slice(0, 4));
  const ahead = (month: number, day: number, said: string | undefined) => {
    const given = said?.match(/\d{4}/)?.[0] ?? (said && /^\d\d$/.test(said) ? `20${said}` : null);
    const date = `${given ?? year}-${pad(month)}-${pad(day)}`;
    if (!isDay(date)) return null;
    // "December 1" said on the 23rd is three weeks ago, not a year away.
    return !given && date < addDays(today, -60) ? `${year + 1}${date.slice(4)}` : date;
  };
  if (at("today")) return today;
  if (at("tomorrow")) return addDays(today, 1);
  if (at("iso")) return isDay(at("iso")!) ? at("iso")! : null;
  if (at("slash")) {
    const [m, d, y] = at("slash")!.split("/");
    return ahead(Number(m), Number(d), y);
  }
  if (at("month")) return ahead(monthOf(at("month")!), parseInt(at("day")!, 10), at("year") || undefined);
  if (at("weekday")) {
    if (at("wm")) return ahead(monthOf(at("wm")!), parseInt(at("wd")!, 10), at("wy") || undefined);
    const wanted = WEEKDAYS.findIndex((d) => d.startsWith(at("weekday")!.slice(0, 3).toLowerCase()));
    const now = weekdayOf(today);
    // "next Friday" is the Friday of next week; "Friday" said on a Friday is a week away.
    if (at("which")?.toLowerCase() === "next") return addDays(today, 7 - ((now + 6) % 7) + ((wanted + 6) % 7));
    return addDays(today, (wanted - now + 7) % 7 || 7);
  }
  return null;
}

/** What could still be typed after a day or a time to make it say more. */
const MAY_GROW = /^(?:,? ?(?:a(?:t(?: \d{0,2}(?::\d{0,2})?)?)?|@ ?\d{0,2}(?::\d{0,2})?|\d{1,2}(?::\d{0,2})?)?)$/i;
const MAY_GROW_TIME = /^(?::\d?|(?: ?(?:[ap]\.?m?\.?)?)|(?:,? (?:o(?:n(?: \p{L}*)?)?)?))$/iu;

/** What can come after "at 5" when it is a time. Before anything else it counts something: "at 5 percent", "at 5 Main Street". */
const AFTER_A_TIME = new RegExp(
  `^(?:$|[,.;:!?)\\n\\uFFFC]| ?[-–—]| +(?:$|\\uFFFC|(?:${[
    "to|with|for|on|and|or|about|in|by|via|over|at|from|until|till|through|then|so|if|re|regarding|as|not|during|near|outside|before|after|since|while|when|unless|because|but|again|instead",
    "sharp|o['’]clock|today|tonight|tomorrow|tmrw|this|next|please|just|only|here|there|i|we|he|she|they|it|is|was|works|ok|okay|the|my|our|your|his|her|their|same|conference|video|phone|zoom|teams",
    `${WEEKDAYS.join("|")}|${MONTH}|[ecmp][sd]?t|utc|gmt|(?:eastern|central|mountain|pacific)(?! \\p{L}+ (?:st|ave|blvd|street|avenue|west|east))`,
  ].join("|")})(?![\\p{L}\\p{N}])))`,
  "iu",
);
/** After a day a number is most often its time; this is what it counts when it isn't: "Friday at 5 percent". */
const COUNTED = /^ +(?:percent|per|points?|people|guests|attendees|dollars|cents|units|sites|locations|places|offices|properties|different|separate|other)(?![\p{L}\p{N}])/u;
/** What a bare number after "at" is, by the words that follow it. `writing`: the last of them may not be finished. */
function numberIs(rest: string, withDay: boolean, writing: boolean): "a time" | "a number" | "unsure" {
  if (AFTER_A_TIME.test(rest)) return "a time";
  if (writing && /^ +[\p{L}'’]+$/u.test(rest)) return "unsure";
  return withDay && /^ +\p{Ll}/u.test(rest) && !COUNTED.test(rest) ? "a time" : "a number";
}
/** The sentence tells of something that has been: a weekday in it is as likely the last one. */
const BEEN = /\b(?:was|were|had|did|met|spoke|talked|called|emailed|sent|filed|served|received|got|signed|came|went|said|told|asked|agreed|testified|appeared|attended|missed|ended|closed|happened|occurred|arrived|left|yesterday|last)\b/i;
/** Unless this is what it was moved to. */
const MOVED_TO = /\b(?:moved|rescheduled|set|reset|pushed|continued|changed|postponed|scheduled|adjourned|booked|due)\b(?: \w+){0,2} (?:to|for|until|till|by|on) $/i;

/** The sentence around a place in the text: a day is read by the words it stands among. */
function around(text: string, at: number): string {
  const start = Math.max(...[".", "?", "!", "\n"].map((c) => text.lastIndexOf(c === "\n" ? c : `${c} `, at - 1)), -1) + 1;
  const end = /[.?!](?:\s|$)|\n/.exec(text.slice(at));
  return text.slice(start, end ? at + end.index : undefined);
}

export function datesIn(text: string, r: DateReading): DateFound[] {
  const read: DateFound[] = [];
  const take = (from: number, raw: string, date: string, time: string | null) => {
    const words = raw.replace(/[ ,.]+$/, (end) => (/[ap]\.m\.$/i.test(raw) ? end : ""));
    read.push({ from, to: from + words.length, date, time });
  };
  const writing = r.caret === text.length;
  const gone = (at: number) => !r.plans && BEEN.test(around(text, at)) && !MOVED_TO.test(text.slice(0, at));

  for (const m of text.matchAll(DAY_FIRST)) {
    const g = m.groups!;
    let time = timeOf(g, "");
    let raw = m[0];
    // "January 5 12 boxes", "Friday at 5 Main Street": a bare number is a time only after "at" or a comma, or with its
    // minutes or am and pm, and only before what comes after a time.
    if (time && g.h && !g.half && !g.m) {
      const it = /at|@/i.test(g.gap ?? "") ? numberIs(text.slice(m.index + raw.length), true, writing) : "a number";
      if (it === "unsure") continue;
      if (it === "a number") {
        time = null;
        raw = raw.slice(0, raw.length - (g.gap ?? "").length - g.h.length);
      }
    }
    const date = dayOf(g, "", r.now.date);
    if (!date) continue;
    // "may 5" is a day; "a march 5 miles long" and "1/2 of the rent" are not.
    if (g.slash && !time && !/(?:^|\s)(?:on|by|before|until|from|to|for|due) $/i.test(text.slice(0, m.index))) continue;
    if (time ? date < r.now.date && !r.plans : !r.plans) continue;
    if (gone(m.index)) continue;
    take(m.index, raw, date, time);
  }
  for (const m of text.matchAll(TIME_FIRST)) {
    const g = m.groups!;
    const time = timeOf(g, "1");
    if (!time) continue;
    const day = dayOf(g, "1", r.now.date);
    const clear = Boolean(g.at || g.half1 || g.m1 || g.noon1);
    // A number alone is only a number.
    if (!clear && !(day && / on /i.test(m[0]))) continue;
    if (g.at && !g.half1 && !g.m1 && !g.noon1 && !day && numberIs(text.slice(m.index + m[0].length), false, writing) !== "a time") continue;
    // "Section 10:30" and "Rule 9 a" are places in a text.
    if (/(?:§|\b(?:section|sec\.?|rule|article|art\.?|chapter|page|part|line|no\.?|exhibit|unit|suite|room|genesis|verse)) ?$/i.test(text.slice(0, m.index))) continue;
    if (day ? day < r.now.date && !r.plans : !r.plans) continue;
    if (gone(m.index)) continue;
    // A time alone is the next one there is.
    const date = day ?? (time > r.now.time ? r.now.date : addDays(r.now.date, 1));
    // "at 10" keeps its "at" in the sentence; "10am Friday" goes whole.
    const lead = g.at?.length ?? 0;
    take(m.index + lead, m[0].slice(lead), date, time);
  }

  // The reading that takes in the most words wins: "9am Monday" over "Monday".
  const found: DateFound[] = [];
  for (const f of read.sort((a, b) => b.to - b.from - (a.to - a.from))) {
    if (!found.every((g) => f.to <= g.from || f.from >= g.to)) continue;
    if (r.dismissed.has(text.slice(f.from, f.to).toLowerCase())) continue;
    if (r.caret > f.from && (r.settled ? r.caret < f.to : r.caret <= f.to)) continue;
    if (!r.settled && r.caret === text.length && (f.time ? MAY_GROW_TIME : MAY_GROW).test(text.slice(f.to))) continue;
    found.push(f);
  }
  return found.sort((a, b) => a.from - b.from);
}

const DAY_NAMES = WEEKDAYS.map((d) => d[0]!.toUpperCase() + d.slice(1, 3));
const MONTH_NAMES = MONTHS.map((m) => m[0]!.toUpperCase() + m.slice(1, 3));

export function timeLabel(time: string): string {
  const [h, m] = time.split(":").map(Number) as [number, number];
  return `${h % 12 || 12}${m ? `:${pad(m)}` : ""} ${h < 12 ? "AM" : "PM"}`;
}

/** "Fri, Dec 26, 10 AM". The year only where it isn't the coming one. */
export function dateLabel(date: string, time: string | null, today: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const far = date.slice(0, 4) !== today.slice(0, 4) && (date < today || date > addDays(today, 300));
  return `${DAY_NAMES[weekdayOf(date)]}, ${MONTH_NAMES[m - 1]} ${d}${far ? `, ${y}` : ""}${time ? `, ${timeLabel(time)}` : ""}`;
}
