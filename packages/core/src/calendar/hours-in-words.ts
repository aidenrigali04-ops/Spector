import { HALF, MONTH, WEEKDAY } from "../docs/hand-on";
import { clockLabel } from "./format";

/*
 * The hours in words for when (in-words.ts): "tonight 9-12", "7:30-3:30", "10 to 11 am". Each is settled as AM or PM
 * here, and written out in full, so that whatever reads the words next can't take it for the other one. What can't be
 * settled is said, never guessed at.
 */

const DAY = 24 * 60;
/** Nothing on a calendar can begin then: "by midnight Friday" is by the end of Friday. */
export const LAST_MINUTE = DAY - 1;

export interface HoursSaid {
  /** The words with their hours written out: "tonight 9-10" is "tonight from 9:00 pm to 10:00 pm". */
  words: string;
  /** Whether they give an hour to begin at. When they do and `end` is null, they don't say when it ends. */
  starts: boolean;
  /** When it ends, in minutes of the day. */
  end: number | null;
  /** There are hours in them that can't be told: which of two, or which half of the day. */
  unclear?: true;
  /** The words could be a date as well as hours, so neither is taken. */
  either?: true;
  notes: string[];
}

interface Clock {
  hour: number;
  minute: number;
  /** It says which half of the day: "2 pm", "14:30", "noon". */
  said: boolean;
  /** The minutes of the day it could be. */
  could: number[];
  /** A number and nothing else, which may be no hour at all. */
  bare: boolean;
  midnight: boolean;
}

const TIME = `(?:(\\d{1,2})(?::([0-5]\\d))?(?:\\s*(${HALF}))?|(noon)|(midnight))`;
const NOT_INSIDE = "(?<![\\w:/.$-])";
const NOTHING_AFTER = "(?![\\w/:%]|[-–]\\d|\\.\\d)";
const SPAN = new RegExp(`(?:\\b(from|between|at|by|until|till)\\s+)?${NOT_INSIDE}${TIME}\\s*(-|–|—|to\\b|until\\b|till\\b|and\\b)\\s*${TIME}${NOTHING_AFTER}`, "gi");
const ONE = new RegExp(`(?:(\\bat|@|\\bfrom|\\bto|\\buntil|\\btill|\\bby|\\bbefore|\\bafter)\\s*(?:about\\s+|around\\s+)?)?${NOT_INSIDE}${TIME}${NOTHING_AFTER}`, "gi");
/** What may follow a number for it to be an hour: "at 10 on Friday", "at 10 January 8", and not "at 10 Main Street". */
const HOUR_ENDS = new RegExp(`^\\s*(?:$|[,.;)&-]|(?:on|this|next|today|tonight|tomorrow|in\\s+the|and|or|to|until|till|the\\s+\\d|${WEEKDAY}|(?:${MONTH})\\.?\\s+\\d{1,2}(?!\\d))\\b)`, "i");
const AFTER_A_MONTH = new RegExp(`\\b(?:${MONTH})\\.?\\s*$`, "i");
/** "2 to 3 weeks", "from 5 to 7 January". */
const COUNTS_ELSE = new RegExp(`^\\s*(?:(?:hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?)\\b|(?:of\\s+)?(?:${MONTH})\\b(?!\\.?\\s+\\d))`, "i");
/** An hour after one of these is when something ends, or has to be done by. */
const NOT_A_START = /^(?:to|until|till|by|before|after)$/i;

function clockOf([hour, minute, half, noon, midnight]: (string | undefined)[]): Clock | null {
  if (noon) return { hour: 12, minute: 0, said: true, could: [DAY / 2], bare: false, midnight: false };
  if (midnight) return { hour: 0, minute: 0, said: true, could: [0], bare: false, midnight: true };
  const [h, m] = [Number(hour), Number(minute ?? 0)];
  const its = { hour: h, minute: m, bare: !minute && !half, midnight: false };
  const morning = (h % 12) * 60 + m;
  if (half) return h < 1 || h > 12 ? null : { ...its, said: true, could: [/^a/i.test(half) ? morning : morning + DAY / 2] };
  if (h > 23) return null;
  if (h > 12 || hour!.startsWith("0")) return { ...its, said: true, could: [h * 60 + m] };
  return { ...its, said: false, could: [morning, morning + DAY / 2] };
}

type Part = "morning" | "afternoon" | "evening";
const PARTS: readonly (readonly [RegExp, Part])[] = [
  [/\b(?:tonight|evening|night)\b/i, "evening"],
  [/\bafternoon\b/i, "afternoon"],
  [/\bmorning\b/i, "morning"],
];

/** When it begins, by the part of the day the words name, or in office hours when they name none. Null when it can't be told. */
function beginsAt(clock: Clock, part: Part | null): number | null {
  if (clock.said) return clock.could[0]!;
  const [am, pm] = clock.could as [number, number];
  if (clock.hour === 12) return part === "evening" ? null : pm;
  if (part === "morning") return am;
  if (part === "evening") return clock.hour > 3 ? pm : null;
  return clock.hour < 8 ? pm : am;
}

/** How long it is from one time to the next time the clock shows the other. */
const until = (from: number, to: number) => (to - from + DAY) % DAY;

/** From when to when, `to` past the day's end when it goes on into the next. Null when that can't be told. */
function spanOf(from: Clock, to: Clock, part: Part | null): { from: number; to: number } | null {
  const nearest = (start: number) => to.could.map((t) => until(start, t)).filter((d) => d > 0).toSorted((a, b) => a - b)[0];
  // "9 to 5 pm", "10 to 2 am": the end says which half of the day it began in.
  if (!from.said && to.said) {
    const [start] = from.could.filter((s) => until(s, to.could[0]!) > 0).toSorted((a, b) => until(a, to.could[0]!) - until(b, to.could[0]!));
    return start === undefined ? null : { from: start, to: start + until(start, to.could[0]!) };
  }
  let start = beginsAt(from, part);
  if (start === null) return null;
  let long = nearest(start);
  // "7:30-3:30" and "7-12" began in the morning: from the evening they'd end at midnight or after.
  if (long && !from.said && !part && start + long >= DAY && start > DAY / 2) {
    start -= DAY / 2;
    long = nearest(start);
  }
  // Two hours in full that go backwards, "2 pm to 1 pm", are a slip.
  return !long || (start + long > DAY && long > DAY / 2) ? null : { from: start, to: start + long };
}

const inFull = (at: number) => `${Math.floor(at / 60) % 12 || 12}:${String(at % 60).padStart(2, "0")} ${at < DAY / 2 ? "am" : "pm"}`;
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "Fri 1-8": January 8 is a Friday too, and seven hours is a long meeting. */
function couldBeADate(from: Clock, to: Clock, beside: string, today: string): boolean {
  const named = new RegExp(`\\b(?:${WEEKDAY})\\b`, "i").exec(beside);
  if (!named || (to.hour - from.hour + 12) % 12 <= 3) return false;
  const [year] = today.split("-").map(Number) as [number];
  return [year, year + 1].some((y) => {
    const day = new Date(Date.UTC(y, from.hour - 1, to.hour));
    const ahead = (day.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
    return day.getUTCMonth() === from.hour - 1 && ahead >= 0 && ahead < 60 && DAYS[day.getUTCDay()] === named[0].slice(0, 3).toLowerCase();
  });
}

/**
 * The hours that words give. Two numbers alone ("Thu 10-11") are hours only when `isADay` finds a day in the words
 * around them. `due` is for a deadline: "by 5 pm" is its time, where a meeting's isn't told by when it's over.
 */
export function hoursIn(words: string, { today, due, isADay }: { today: string; due: boolean; isADay: (words: string) => boolean }): HoursSaid {
  const said = words.replace(/\b(?:12(?::00)?\s+)?(?:noon|midday)\b/gi, "noon").replace(/\b(?:12(?::00)?\s+)?midnight\b/gi, "midnight");
  const parts = PARTS.filter(([form]) => form.test(said)).map(([, part]) => part);
  const part = parts.length === 1 ? parts[0]! : null;
  const none: HoursSaid = { words, starts: false, end: null, notes: [] };
  const unclear = (note = `Spector couldn't work out the time in “${words}”.`): HoursSaid => ({ ...none, unclear: true, notes: [note] });
  const around = (from: number, to: number, hours: string) => `${said.slice(0, from).trimEnd()} ${hours} ${said.slice(to).trimStart()}`.trim();

  /** The words with these hours in them, from when to when. */
  const taken = (from: Clock, to: Clock | null, write: (hours: string) => string): HoursSaid => {
    const which = (start: number) =>
      // Office hours have two sevens, and people mean either.
      !from.said && !to?.said && !part && start === 19 * 60 + from.minute ? [`“${words}” doesn't say AM or PM. Spector took ${clockLabel(start)}.`] : [];
    if (!to) {
      const start = beginsAt(from, part);
      if (start === null) return unclear();
      return { words: write(`at ${inFull(start)}`), starts: true, end: null, notes: which(start) };
    }
    const span = spanOf(from, to, part);
    if (!span) return unclear();
    const end = Math.min(span.to, DAY);
    return {
      words: write(`from ${inFull(span.from)} to ${inFull(Math.min(end, LAST_MINUTE))}`),
      starts: true,
      end,
      notes: [...which(span.from), ...(span.to > DAY ? ["It goes on past midnight, so it ends at midnight here. Set the end yourself."] : [])],
    };
  };

  for (const m of said.matchAll(SPAN)) {
    const [from, to] = [clockOf(m.slice(2, 7)), clockOf(m.slice(8, 13))];
    const [before, after] = [said.slice(0, m.index), said.slice(m.index + m[0].length)];
    if (!from || !to || (/^and/i.test(m[7]!) && !/^between/i.test(m[1] ?? "")) || (to.bare && COUNTS_ELSE.test(after)) || (from.bare && AFTER_A_MONTH.test(before))) continue;
    if (from.bare && to.bare && !/^(?:from|between)$/i.test(m[1] ?? "")) {
      if (!isADay(`${before} ${after}`)) continue;
      if (couldBeADate(from, to, `${before} ${after}`, today)) return { ...unclear(`“${words}” could be a date or hours, so neither has changed.`), either: true };
    }
    // Another hour beside the two: which it is can't be told.
    if (hoursAlone(`${before} · ${after}`).length) return unclear();
    return taken(from, to, (hours) => around(m.index, m.index + m[0].length, hours));
  }

  const all = hoursAlone(said);
  const [one, two] = all;
  if (!one) return none;
  if (two) {
    // "from 10 am on Friday until 2 pm", and not "10 am or 2 pm".
    const joined = /^(?:to|until|till)$/i.test(two.lead) || /^\s*[-–—]\s*$/.test(said.slice(one.to, two.from));
    if (all.length > 2 || !joined || NOT_A_START.test(one.lead)) return unclear();
    return taken(one.clock, two.clock, (hours) => `${said.slice(0, one.from)} ${hours} ${said.slice(one.to, two.from)} ${said.slice(two.to)}`.replace(/\s+/g, " ").trim());
  }
  const write = (hours: string) => around(one.from, one.to, hours);
  const atTheEnd = one.clock.midnight || (one.clock.hour === 12 && !one.clock.said && part === "evening");
  if (atTheEnd) return due ? { words: write(`at ${inFull(LAST_MINUTE)}`), starts: true, end: null, notes: [] } : unclear();
  if (/^after$/i.test(one.lead) || (!due && NOT_A_START.test(one.lead))) return { ...unclear(`“${words}” doesn't say when it starts.`), words: write("") };
  return taken(one.clock, null, write);
}

/** Each hour that stands by itself, with the word before it: "2 pm", "14:30", "noon", and a number alone only after "at". */
function hoursAlone(words: string): { lead: string; clock: Clock; from: number; to: number }[] {
  return [...words.matchAll(ONE)].flatMap((m) => {
    const clock = clockOf(m.slice(2, 7));
    const to = m.index + m[0].length;
    if (!clock || (clock.bare && (!/^(?:at|@)$/i.test(m[1] ?? "") || !HOUR_ENDS.test(words.slice(to))))) return [];
    return [{ lead: m[1] ?? "", clock, from: m.index, to }];
  });
}
