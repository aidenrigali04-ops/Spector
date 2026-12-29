import type { ChangeProposal } from "../answer";
import { clockLabel } from "../calendar/format";
import { addDays } from "../calendar/week";
import { zonedParts, zonedTime } from "../crm/time";
import { daySaid } from "../messages/spector";
import { dayNamed } from "./findings";
import type { PassageLink } from "./passages";

/*
 * Handing work on from a document (Slice 8, Task 44): "make a task for Sam to send the exhibits by Friday", "add the
 * closing date to the calendar", "log 1.2 hours for drafting this". What's asked for comes back as cards, the chat's
 * own (`ChangeProposal`), and each does nothing until the person confirms it.
 */

/** What can be handed on. */
export type HandOnProposal = Extract<ChangeProposal, { kind: "add_task" | "add_event" | "log_time" | "draft_message" | "start_agreement" }>;

/** The most cards one request makes. */
export const HAND_ON_MAX = 8;

export interface HandOnItem {
  proposal: HandOnProposal;
  /** Where in the document it's from. None when it's the person's own words alone. */
  from: PassageLink[];
  /** Days, figures and quoted words that are in neither the document nor what they asked. */
  unsure: string[];
  /** What to know before confirming it: a colleague who wasn't found, a day the words don't name, one like it already there. */
  notes: string[];
}

export type HandOn =
  | {
      status: "handed";
      items: HandOnItem[];
      /** What was asked for and can't be made here, each in a sentence. */
      cant: string[];
      /** Left out because they named no place in the document. */
      dropped: number;
      /** As many came back as are shown at once: there may be more. */
      full?: true;
      /** Who a task can be for, the person asking first. */
      people: { id: string; name: string }[];
    }
  /** It asks for none of these: a question, or a change to the text. */
  | { status: "not_handed" }
  | { status: "empty" }
  | { status: "too_long" }
  | { status: "refused" };

const POLITE = /^(?:(?:can|could|would|will) (?:you|we) |please,? |spector,? |now |then |and |also |ok(?:ay)?,? |next,? |let'?s )+/i;
export const WEEKDAY = "sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs?(?:day)?)?|fri(?:day)?|sat(?:urday)?";
export const MONTH = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const AGREEMENT = "(?:agreements?|ndas?|engagement letters?|retainers?)";
/** The ways of asking for one of them. Each begins with what to do: a question about a task isn't one. */
const HANDS_ON: readonly RegExp[] = [
  // A task.
  /^(?:make|create|add|set up|open|give|assign|set|turn|i need)\b.*\b(?:tasks?|to-?dos?|reminders?)\b/i,
  /^(?:assign|remind)\s+\S/i,
  // The calendar.
  /^(?:add|put|enter|mark|save|set|get)\b.*\b(?:calendar|diary)\b/i,
  /^(?:schedule|calendar|book)\s+(?:an?|the|this|that|it|these|those|our|my)\b/i,
  /^(?:make|create|set up|add)\b.*\b(?:calendar|events?)\b/i,
  /^(?:set up|arrange)\s+(?:an?|the|our|my)\s+(?:[\w-]+\s+){0,3}(?:meeting|call|appointment|consultation|deposition)\b/i,
  new RegExp(`^(?:make|create|add)\\s+(?:an?|the)\\s+(?:[\\w-]+\\s+){0,3}(?:meeting|call|hearing|deposition|deadline|appointment)\\s+(?:for|on|by|at)\\s+(?:next\\s+)?(?:\\d|today|tomorrow|${WEEKDAY}|${MONTH})\\b`, "i"),
  // Time worked.
  /^(?:log|record|enter|track|bill)\b.*(?:\btime\b|\d\s*(?:h|m)\b|\b(?:hours?|hrs?|minutes?|mins?)\b)/i,
  /^(?:add|make|create|put in)\b.*\btime entr(?:y|ies)\b/i,
  /^(?:add|put)\b.*(?:\d\s*h|\b(?:hours?|hrs?|minutes?|mins?))\s+(?:of my time |to my time |for|on)\b/i,
  // A message to colleagues.
  /^(?:tell|message|ping|notify|dm)\s+(?!me\b|us\b)\S/i,
  /^let\b.*\bknow\b/i,
  /^(?:post|share|send|draft|write)\b.*\b(?:team|channel|colleagues?|everyone (?:here|at the firm|on the matter))\b/i,
  // An agreement.
  new RegExp(`^(?:start|open|set up)\\b.*\\b${AGREEMENT}\\b`, "i"),
  new RegExp(`^(?:make|create|prepare|draft|send)\\b.*\\b${AGREEMENT}\\b.*\\b(?:from (?:this|the|our|a)|templates?|for (?:them|the client|signature|signing)|to sign|in agreements)\\b`, "i"),
  /^(?:send|get|put) (?:this|it) (?:out )?(?:for|to be) (?:signature|signing|signed)\b/i,
];
/** An agreement's own words, which are neither the calendar nor anything on it. */
const ITS_TERMS = /\bevents? of default\b|\bcalendar (?:days?|weeks?|months?|quarters?|years?|periods?)\b/gi;
/** "Add a task to the list in section 4": the document's own. */
const IN_THE_TEXT = /\b(?:to|in|into) (?:the |this )?(?:list|table|text|section|clause|paragraph|article|exhibit|schedule|recitals?|document|draft)\b/i;

/**
 * Whether what's asked is for a task, a date on the calendar, a time entry, a message to colleagues or an agreement, and
 * not a question or a change to the text. A close call may come out either way: what's found to be neither is then asked
 * as a question.
 */
export function asksToHandOn(request: string): boolean {
  const asked = request.replace(/\s+/g, " ").trim().replace(/[’‘]/g, "'").replace(POLITE, "").replace(ITS_TERMS, "term");
  if (!HANDS_ON.some((way) => way.test(asked))) return false;
  return !IN_THE_TEXT.test(asked) || /\b(?:calendar|diary|time entry|channel|my time)\b/i.test(asked);
}

export const HALF = "[ap]\\.?\\s?m\\b\\.?";
const HOUR = `(\\d{1,2})(?::([0-5]\\d))?\\s*(${HALF})?`;
const NOON = "\\bnoon\\b|\\bmidday\\b";
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** What may follow an hour that says neither AM nor PM: "from 2 to 3 on Friday", and not "from 2 to 3 weeks". */
const HOUR_ENDS = `(?=\\s*(?:$|[,.;)]|(?:on|this|next|today|tomorrow|yesterday|in\\s+the|${WEEKDAY})\\b))`;
/** "from 2 to 3:30", "between 2 and 3 pm", "2-3:30pm". */
const SPAN = new RegExp(`(?:\\b(from|between|at|by)\\s+)?(?<![\\w:/.-])${HOUR}\\s*(-|–|to\\b|until\\b|till\\b|and\\b)\\s*${HOUR}(?![\\w/:%-])`, "i");
/** One time: "2 pm", "14:30", "noon", and an hour alone only after "at". */
const ONE = new RegExp(`(?<![\\w:/.-])(?:\\d{1,2}(?::[0-5]\\d)?\\s*${HALF}|\\d{1,2}:[0-5]\\d(?![\\d:]))|${NOON}|\\bat\\s+\\d{1,2}(?![\\w/:%.-]*\\d)${HOUR_ENDS}`, "gi");

const pad = (n: number) => String(n).padStart(2, "0");
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const later = (time: string, minutes: number) => {
  const at = minuteOf(time) + minutes;
  return at < 24 * 60 ? `${pad(Math.floor(at / 60))}:${pad(at % 60)}` : "23:59";
};

/** An hour as it's said. Without AM or PM it's the one in office hours, as everywhere times are typed (messages/when.ts). */
function hourSaid(hour: string, minute = "00", half?: string): string | null {
  const h = Number(hour);
  if (half) return h < 1 || h > 12 ? null : `${pad((h % 12) + (/^p/i.test(half) ? 12 : 0))}:${minute}`;
  if (h > 23) return null;
  return `${pad(h > 0 && h < 8 && !hour.startsWith("0") ? h + 12 : h)}:${minute}`;
}

const ENDS = new RegExp(`^${HOUR_ENDS}`, "i");
function spanSaid(m: RegExpExecArray): { from: string; to: string } | null {
  const [, lead, h1, m1, half1, joined, h2, m2, half2] = m as unknown as [string, string?, string?, string?, string?, string?, string?, string?, string?];
  if ((/^and/i.test(joined!) && !/^between/i.test(lead ?? "")) || !(half1 || half2 || (m1 && m2) || /^(?:from|between)$/i.test(lead ?? ""))) return null;
  if (!half2 && !m2 && !ENDS.test(m.input.slice(m.index + m[0].length))) return null;
  const morning = (half?: string) => half && /^a/i.test(half);
  // "11 to 1 pm": the first is in whichever half of the day comes before the second.
  const from = hourSaid(h1!, m1, half1 ?? (half2 && Number(h1) <= 12 ? (Number(h1) % 12 > Number(h2) % 12 && !morning(half2) ? "am" : half2) : undefined));
  if (!from) return null;
  // "2 pm to 3", "from 9 to 5": the second is the next time the clock shows it.
  const next = [hourSaid(h2!, m2, "am"), hourSaid(h2!, m2, "pm")].filter((t) => t !== null).toSorted().find((t) => t > from);
  const to = half2 || Number(h2) > 12 ? hourSaid(h2!, m2, half2) : next;
  return to && to > from ? { from, to } : null;
}

/** The times in words for when. `to` is null when they give only when it starts. Null for none, and for more than one stretch. */
export function timesIn(words: string): { from: string; to: string | null } | null {
  const span = SPAN.exec(words);
  const both = span && spanSaid(span);
  if (both) return `${words.slice(0, span.index)} ${words.slice(span.index + span[0].length)}`.match(ONE) ? null : both;
  const all = [...words.matchAll(ONE)];
  const read = all.map(([said]) => {
    if (new RegExp(NOON, "i").test(said)) return "12:00";
    const [, hour, minute, half] = new RegExp(HOUR, "i").exec(said)!;
    return hourSaid(hour!, minute, half);
  });
  const [from, to] = read;
  if (!from || to === null || read.length > 2) return null;
  if (to === undefined) return { from, to: null };
  // "from 10 am on Friday until 2 pm", and not "10 am or 2 pm".
  const between = words.slice(all[0]!.index + all[0]![0].length, all[1]!.index);
  return to > from && /\b(?:to|until|till)\b|[-–]/i.test(between) ? { from, to } : null;
}

/** The time of day that words give, from when to when: "at 2 pm" is an hour from then, and "from 2 to 3:30 pm" both. */
export function clockSaid(words: string): { from: string; to: string } | null {
  const said = timesIn(words);
  return said && { from: said.from, to: said.to ?? later(said.from, 60) };
}

/** Whose clock a time is on, said just after it. The first four are the usual ones in a lawyer's papers. */
const ZONES: readonly (readonly [RegExp, string])[] = [
  [/^(?:eastern|e[sd]?t$)/i, "America/New_York"],
  [/^(?:central|c[sd]?t$)/i, "America/Chicago"],
  [/^(?:mountain|m[sd]?t$)/i, "America/Denver"],
  [/^(?:pacific|p[sd]?t$)/i, "America/Los_Angeles"],
  [/^alaska/i, "America/Anchorage"],
  [/^hawaii/i, "Pacific/Honolulu"],
  [/^(?:utc|gmt)$/i, "UTC"],
];
const ZONE = "(?:\\b(?:eastern|central|mountain|pacific|alaska|hawaii(?:an)?)\\b(?:\\s+(?:standard|daylight|prevailing))?(?:\\s+time)?|\\b(?:[ecmp][sd]?t|utc|gmt)\\b|\\b(?:\\p{L}+\\s+){1,2}time\\b)";
const CLOCK_ZONE = new RegExp(`(?:${HALF}|:[0-5]\\d|${NOON})\\s*,?\\s*\\(?(${ZONE})\\)?`, "iu");

/** What's left of words for when, without the time of day: "on Thursday from 2 to 3 pm" is "on Thursday". */
export function withoutClock(words: string): string {
  const zone = CLOCK_ZONE.exec(words)?.[1];
  const said = zone ? words.replace(new RegExp(`\\s*\\(?${zone}\\)?`), "") : words;
  const span = SPAN.exec(said);
  const left = span && spanSaid(span) ? `${said.slice(0, span.index)} ${said.slice(span.index + span[0].length)}` : said;
  return left
    .replace(new RegExp(`\\s*,?\\s*(?:\\b(?:at|from|by|until|till|to)\\s+)?(?:${ONE.source})`, "gi"), " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,]+|[\s,]+$/g, "");
}

/**
 * The day that words for when come to: the person's own counted from `now`, and a passage's (`inText`) only as it's
 * written there, since "within ten days" in a document starts from something it doesn't say. Null when they name none.
 */
export function workDay(when: { words: string; inText: string | null } | null, now: Date, timeZone: string): string | null {
  if (!when) return null;
  const words = withoutClock(when.words);
  const written = dayNamed(when.words, when.inText ?? when.words) ?? dayNamed(words, when.inText ?? words);
  if (written || when.inText !== null) return written;
  if (/\byesterday\b/i.test(words)) return addDays(zonedParts(now, timeZone).date, -1);
  return daySaid(words, now.toISOString(), timeZone);
}

/** The day work was done on, which has been: "on Monday" is the last one there was. */
export function dayWorked(when: { words: string; inText: string | null } | null, now: Date, timeZone: string): string | null {
  const day = workDay(when, now, timeZone);
  if (!when || when.inText !== null || dayNamed(when.words, when.words)) return day;
  const today = zonedParts(now, timeZone).date;
  const ago = /\b(\d{1,2}|an?|one|two|three|four|five|six)\s+(day|week)s?\s+ago\b/i.exec(when.words);
  if (ago) return addDays(today, -(/^\d/.test(ago[1]!) ? Number(ago[1]) : AMOUNTS[ago[1]!.toLowerCase()]!) * (ago[2]!.toLowerCase() === "week" ? 7 : 1));
  const named = [...when.words.matchAll(new RegExp(`(?:\\b(\\w+)\\s+)?\\b(${WEEKDAY})\\b`, "gi"))];
  if (named.length !== 1 || /^(?:next|every|each|since|before|after|and|or|to)$/i.test(named[0]![1] ?? "") || /\d/.test(withoutClock(when.words))) return day;
  const back = (new Date(`${today}T00:00:00Z`).getUTCDay() - WEEKDAYS.findIndex((d) => d.startsWith(named[0]![2]!.toLowerCase().slice(0, 3))) + 7) % 7;
  return addDays(today, -(back || (/^last$/i.test(named[0]![1] ?? "") ? 7 : 0)));
}

/**
 * The time of day that words give, on the firm's clock (or on `whose` it is), for something on `day`; and that day there,
 * which another zone's may not be. `notes` is what to know of whose clock it was.
 */
export function timeOn(words: string, day: string | null, now: Date, timeZone: string, whose = "the firm's"): { day: string | null; time: { from: string; to: string } | null; notes: string[] } {
  const said = timesIn(words);
  if (!said) return { day, time: null, notes: [] };
  const notes: string[] = [];
  const zone = CLOCK_ZONE.exec(words)?.[1];
  const is = zone && ZONES.find(([form]) => form.test(zone.trim()))?.[1];
  let { from, to } = said;
  let on = day;
  if (is) {
    const there = day ?? zonedParts(now, timeZone).date;
    const here = (time: string) => zonedParts(new Date(zonedTime(there, time, is)), timeZone);
    const [start, end] = [here(from), to && here(to)];
    if (start.time !== from) {
      notes.push(`${clockLabel(minuteOf(from))} ${zone.trim()} is ${clockLabel(minuteOf(start.time))} on ${whose} clock${start.date > there ? ", the next day" : start.date < there ? ", the day before" : ""}.`);
      from = start.time;
      to = end && (end.date === start.date ? end.time : "23:59");
      on = day && start.date;
    }
  } else if (zone && !/^(?:this|that|the|same|any|on|by|in|at|for|of)\b/i.test(zone)) notes.push(`“${zone.trim()}” may not be ${whose} time. Check it.`);
  return { day: on, time: { from, to: to ?? later(from, 60) }, notes };
}

const AMOUNTS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, "twenty-five": 25, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, ninety: 90,
}; // prettier-ignore
const AMOUNT = Object.keys(AMOUNTS).toSorted((a, b) => b.length - a.length).join("|");
const HOURS = "(?:hours?|hrs?|h)(?![a-z])";
const PARTS: Record<string, string> = { half: "30", quarter: "15", three: "45" };
/** The ways a length of time is said, each as figures: "an hour and a half" is "1 h 30 min". */
const AS_FIGURES: readonly (readonly [RegExp, (...found: string[]) => string])[] = [
  [/\s*([½¼¾])/g, (_, f) => ` ${{ "½": "1/2", "¼": "1/4", "¾": "3/4" }[f!]}`],
  [/\bforty five\b/g, () => "forty-five"],
  [/\b(?:an?\s+|one[\s-])?(half|quarter|(?=three)three[\s-]quarters)[\s-](?:of\s+)?(?:an?\s+)?hour\b/g, (_, part) => `${PARTS[part!.slice(0, 5)] ?? PARTS[part!]} min`],
  [new RegExp(`(?<![\\w/.])(?:(\\d{1,2})\\s+)?([1-3])/([24])\\s*(?:of\\s+an\\s+)?(?=${HOURS})`, "g"), (_, whole, top, under) => `${Number(whole ?? 0) + Number(top) / Number(under)} `],
  [new RegExp(`(?<![\\w:/.])(\\d{1,2}):([0-5]\\d)\\s*${HOURS}`, "g"), (_, h, m) => `${h} h ${m} min`],
  [/(?<![\w:/.])(\d{1,2})h([0-5]\d)(?![\w.])/g, (_, h, m) => `${h} h ${m} min`],
  [new RegExp(`(?<![\\w-])(${AMOUNT})[\\s-]+(?=(?:hours?|hrs?|minutes?|mins?)\\b)`, "g"), (_, n) => `${AMOUNTS[n!]} `],
  [/(\b(?:hours?|hrs?))\s+and\s+(?:an?\s+)?(half|quarter|three[\s-]quarters)\b(?!\s+(?:of|hours?))/g, (_, hours, part) => `${hours} ${PARTS[part!.slice(0, 5)] ?? PARTS[part!]} min`],
];
const FIGURE = "(\\d{1,4}(?:\\.\\d{1,3})?|\\.\\d{1,3})\\s*-?\\s*";
const MINUTES = "(?:minutes?|mins?|m)(?![a-z])";
const LENGTH = new RegExp(`(?<![\\w.$])(?:${FIGURE}${HOURS}(?:\\s*,?\\s*(?:and\\s+)?${FIGURE}${MINUTES})?|${FIGURE}${MINUTES})`, "g");
/** What makes it another length than it reads as: "2-3 hours", "1/2 hour" as a date, "an hour or two", "1 hour 15". */
const MORE_BEFORE = new RegExp(`(?:\\d\\s*(?:[/:.,–-]|to|or|and)?|[a-z]-|\\b(?:hundred|${AMOUNT})\\s+(?:to|or|and))\\s*$`);
const MORE_AFTER = new RegExp(`^\\s*(?:(?:-|–|to\\b|or\\b)\\s*(?:\\d|(?:half|${AMOUNT.replace(/\|an?\b/g, "")})\\b)|(?:,|and\\b)?\\s*\\d)`);

/**
 * The minutes that words give: "1.2 hours", "an hour and a half", "1h 30m", "45 minutes". Null when they give none, more
 * than a day, or anything that isn't one length in full: it goes on a bill, so the person is asked instead.
 */
export function minutesSaid(words: string): number | null {
  const said = AS_FIGURES.reduce((s, [form, as]) => s.replace(form, as), words.toLowerCase());
  const [one, ...others] = [...said.matchAll(LENGTH)];
  if (!one || others.length || MORE_BEFORE.test(said.slice(0, one.index)) || MORE_AFTER.test(said.slice(one.index + one[0].length))) return null;
  const total = Math.round(Number(one[1] ?? 0) * 60 + Number(one[2] ?? one[3] ?? 0));
  return total > 0 && total <= 24 * 60 ? total : null;
}

const SMALL_WORDS = new Set(["the", "and", "for", "our", "their", "with", "this", "that"]);
const telling = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !SMALL_WORDS.has(w)));
/** Whether two titles are of one thing: every telling word of the shorter is in the other. */
export function sameWork(a: string, b: string): boolean {
  const [short, long] = [telling(a), telling(b)].toSorted((x, y) => x.size - y.size) as [Set<string>, Set<string>];
  return short.size > 0 && [...short].every((w) => long.has(w));
}
