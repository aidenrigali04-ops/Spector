import { zonedParts } from "../crm/time";
import { fold } from "../crm/search";
import { minutesSaid, MONTH, timeOn, timesIn, WEEKDAY, withoutClock, workDay } from "../docs/hand-on";
import { named } from "../messages/search";
import type { EventKind } from "./event-input";

/*
 * An event in words (Calendar's AI, part 1): "Prep Sam for the Bellhaven hearing Thu 10-11 at her office", typed as a
 * title, fills the form in. A model says which words are the title, the time, the place, the people and the matter. The
 * day, the hours, the colleagues and the matter are worked out here from those words. What can't be is said, and left as
 * it was. Nothing is saved: the form is, by whoever is filling it in.
 */

/** As long as an event's title may be. */
export const EVENT_WORDS_MAX = 300;

export type WordsKind = Exclude<EventKind, "out_of_office">;

/** What the words say of when, in minutes of the day on the calendar's clock. What they don't say is null. */
export interface WordsWhen {
  day: string | null;
  start: number | null;
  end: number | null;
  /** How long it is, when they give that and no hour. */
  minutes: number | null;
}

export interface WordsMatter {
  id: string;
  name: string;
  clientName: string;
}

export interface EventInWords {
  kind: WordsKind;
  title: string;
  when: WordsWhen;
  location: string | null;
  description: string | null;
  matter: WordsMatter | null;
  /** The matters it could be, to choose from, when the words fit more than one. */
  matters: WordsMatter[];
  /** Colleagues they name. Nobody else can be a guest. */
  guests: { id: string; name: string }[];
  /** What wasn't read, and what to check, each in a sentence. */
  notes: string[];
}

export type ReadInWords =
  | { status: "read"; event: EventInWords }
  /** There's no event in them. */
  | { status: "none" }
  /** Time away, which only the full editor makes. */
  | { status: "away" }
  | { status: "refused" };

/* ───────────────────────────── whether to offer it ───────────────────────────── */

const HAS_WHEN = new RegExp(
  `\\b(?:today|tonight|tomorrow|noon|midday|next\\s+(?:week|month)|(?:${WEEKDAY})|(?:${MONTH})\\.?\\s+\\d{1,2}|\\d{1,2}\\s+(?:${MONTH}))\\b|(?<![\\w/.-])(?:\\d{1,2}(?::[0-5]\\d)?\\s*[ap]\\.?\\s?m\\b|\\d{1,2}:[0-5]\\d(?!\\d)|\\d{1,2}/\\d{1,2}(?!\\d))`,
  "i",
);
/** Words enough for a person, a place or a matter to be among them. */
const A_SENTENCE = 5;

/** Whether a title may hold more than a title: a day, an hour, or as many words as a sentence. */
export function saysAnEvent(title: string): boolean {
  const words = title.match(/[\p{L}\p{N}][\p{L}\p{N}'’&:/.-]*/gu) ?? [];
  return title.length <= EVENT_WORDS_MAX && words.length > 1 && (words.length >= A_SENTENCE || HAS_WHEN.test(title));
}

/* ───────────────────────────── when ───────────────────────────── */

const DAY_MINUTES = 24 * 60;
/** Nothing on a calendar can begin then: "by 11:59 PM" is by the end of the day. */
const LAST_MINUTE = DAY_MINUTES - 1;
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const today = (now: Date, timeZone: string) => zonedParts(now, timeZone).date;
const A_WEEKDAY = new RegExp(`\\b(?:${WEEKDAY})\\b`, "gi");
/** A date as it's written: "January 8", "8 January 2027", "1/8/27", "2027-01-08", "the 8th". */
const DATE = new RegExp(
  `\\b(?:${MONTH})\\.?\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?(?![\\w:])|(?<![\\w:/.-])\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\b\\.?(?:,?\\s+\\d{4})?|(?<![\\w/.-])(?:\\d{1,2}/\\d{1,2}(?:/\\d{2}(?:\\d{2})?)?|\\d{4}-\\d{2}-\\d{2})(?![\\w/-])|\\bthe\\s+\\d{1,2}(?:st|nd|rd|th)\\b(?!\\s+(?:of\\s+)?(?:${MONTH})\\b)`,
  "gi",
);
const DAY_FIRST = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(.*)$`, "i");
const real = (day: string) => !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);

/** "the 8th": the next one there is. */
function dayOfMonth(n: number, from: string): string | null {
  const [y, m] = from.split("-").map(Number) as [number, number];
  for (let i = 0; i < 12; i++) {
    const day = new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 8) + String(n).padStart(2, "0");
    if (real(day) && day >= from) return day;
  }
  return null;
}

const COUNTS: Record<string, string> = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
/** What else may stand with a day, and say nothing more of it. */
const BESIDE_A_DAY = /\b(?:today|tonight|tomorrow|yesterday|(?:this|next)\s+week|in\s+(?:an?|\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:days?|weeks?)|(?:early|late|first thing)|(?:in\s+the\s+)?(?:mornings?|afternoons?|evenings?|night))\b/gi;
const FILLER = /^(?:on|at|for|the|this|around|about|by|in|from|and|to|of|a|an|next|our|due|before|until|till|coming|starting|no|later|than|st|nd|rd|th)$/i;

/**
 * The day that words come to, without their hours, and what in them says something more. A date says it over a weekday
 * beside it. One without its year that has gone by is next year's: a calendar is for what's to come.
 */
function dayMeant(words: string, now: Date, timeZone: string): { day: string | null; rest: string } {
  const plain = words.replace(/\bin\s+([a-z]+)(?=\s+(?:days?|weeks?)\b)/gi, (all, n: string) => (COUNTS[n.toLowerCase()] ? `in ${COUNTS[n.toLowerCase()]}` : all));
  const dates = plain.match(DATE) ?? [];
  const weekdays = plain.match(A_WEEKDAY) ?? [];
  const left = plain.replace(DATE, " ").replace(BESIDE_A_DAY, " ").replace(A_WEEKDAY, " ");
  const rest = (left.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.test(w)).join(" ");
  const none = { day: null, rest };
  if (dates.length > 1 || (!dates.length && weekdays.length > 1)) return none;
  const [date] = dates;
  if (!date) {
    // A week isn't a day of it.
    if (/\b(?:this|next)\s+week\b/i.test(plain) && !weekdays.length) return none;
    return { day: workDay({ words: plain, inText: null }, now, timeZone), rest };
  }
  const nth = /^the\s+(\d+)/i.exec(date);
  if (nth) return { day: dayOfMonth(Number(nth[1]), today(now, timeZone)), rest };
  const day = workDay({ words: date.replace(/\bthe\s+/i, "").replace(DAY_FIRST, "$2 $1$3"), inText: null }, now, timeZone);
  if (!day || day >= today(now, timeZone) || /\d{4}|\/\d+\//.test(date)) return { day, rest };
  const next = `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
  return { day: real(next) ? next : null, rest };
}

const CLOCK = "(\\d{1,2})(:[0-5]\\d)?";
const BARE_HOURS = new RegExp(`(?<![\\w:/.-])${CLOCK}\\s*(?:-|–|to)\\s*${CLOCK}(?![\\w/:%-])`, "i");
/**
 * The hours in words, as they're read elsewhere (../docs/hand-on.ts). "Thu 10-11" is from 10 to 11: with the day said
 * beside them, two numbers are hours, and "Dec 10-11" is two days. "Tonight at 8" is in the evening.
 */
function withHours(words: string, now: Date, timeZone: string): string {
  const half = /\b(?:tonight|evening|afternoon|night)\b/i.test(words) ? "pm" : /\bmorning\b/i.test(words) ? "am" : null;
  const said = words
    .replace(/\b(?:12\s+)?(?:noon|midday)\b/gi, "12 pm")
    .replace(new RegExp(`\\bat\\s+${CLOCK}(?!\\d|[:/]|\\s*[ap]\\.?\\s?m\\b)`, "gi"), (all, h: string) => (half && Number(h) > 0 && Number(h) < 12 ? `${all} ${half}` : all));
  const bare = BARE_HOURS.exec(said);
  if (!bare || Number(bare[1]) > 12 || Number(bare[3]) > 12) return said;
  const [before, after] = [said.slice(0, bare.index).replace(/\bfrom\s*$/i, "").trim(), said.slice(bare.index + bare[0].length).trim()];
  if (new RegExp(`\\b(?:${MONTH})\\.?$`, "i").test(before) || !dayMeant(`${before} ${after}`, now, timeZone).day) return said;
  const led = `${before} from ${bare[1]}${bare[2] ?? ""} to ${bare[3]}${bare[4] ?? ""}${half ? ` ${half}` : ""} ${after}`.trim();
  return timesIn(led)?.to ? led : said;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day: string) => DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
const dateSaid = (day: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** What words for when come to, and what of them can't be told. `length` is the words for how long. */
export function whenInWords(words: string | null, length: string | null, now: Date, timeZone: string): { when: WordsWhen; notes: string[] } {
  const minutes = length === null ? null : minutesSaid(length);
  const notes: string[] = [];
  if (length !== null && minutes === null) notes.push(`“${length}” isn't a length Spector can work out.`);
  if (!words) return { when: { day: null, start: null, end: null, minutes }, notes };
  const said = withHours(words, now, timeZone);
  const left = withoutClock(said);
  const meant = dayMeant(left, now, timeZone);
  const { day, time, notes: clocks } = timeOn(said, meant.day, now, timeZone, "your calendar's");
  notes.push(...clocks);
  if (!day && (left.match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => !FILLER.test(w))) notes.push(`“${left}” isn't a day Spector can work out, so the day hasn't changed.`);
  else if (meant.rest) notes.push(`Spector read only part of “${words}”. Check the day and the time.`);
  if (day) {
    const named = left.match(A_WEEKDAY)?.map((w) => DAYS.find((d) => d.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase())) ?? [];
    if (named.length === 1 && meant.day && named[0] !== weekday(meant.day)) notes.push(`${dateSaid(meant.day)} is a ${weekday(meant.day)}, not a ${named[0]}. Check the day.`);
    if (day < today(now, timeZone)) notes.push("That day has gone by.");
  }
  if (!time) return { when: { day, start: null, end: null, minutes }, notes };
  const start = minuteOf(time.from);
  const until = timesIn(said)?.to ? minuteOf(time.to) : start + (minutes ?? 60);
  return { when: { day, start, end: Math.min(until, DAY_MINUTES), minutes: null }, notes };
}

/** Where an event is on the grid: a span of minutes on a day, or all of it. */
export type Slot = { allDay: false; day: string; start: number; end: number } | { allDay: true; day: string };

/** Where the words put an event that's at `slot` now. What they don't say stays, but a deadline without an hour is all day. */
export function slotInWords({ kind, when: { day, start, end, minutes } }: Pick<EventInWords, "kind" | "when">, slot: Slot): Slot {
  const on = day ?? slot.day;
  if (start !== null && end !== null) return { allDay: false, day: on, start, end };
  if (kind === "deadline" || slot.allDay) return { allDay: true, day: on };
  return { allDay: false, day: on, start: slot.start, end: minutes === null ? slot.end : Math.min(slot.start + minutes, DAY_MINUTES) };
}

/* ───────────────────────────── who and what about ───────────────────────────── */

/** A matter the person can open, with every name it may go by. */
export interface MatterNames extends WordsMatter {
  number: string;
  /** Its client's other names. */
  also: string[];
  closed: boolean;
}

/** What says what kind of thing it is, and not which one. */
const ANY_MATTER = new Set(
  "a an and at about for from in of on or our re regarding the their to v vs versus with new old case cases matter matters file client clients hearing hearings trial call calls meeting deposition depo deadline motion filing inc incorporated llc llp lp ltd limited co corp corporation company pllc pc".split(" "),
);
const wordsOf = (s: string) => fold(s).replace(/['’]s\b/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];
const CHOICES = 4;

/** The words that say which matter it is, as they're looked for. */
export const matterWords = (words: string): string[] => [...new Set(wordsOf(words))].filter((w) => !ANY_MATTER.has(w));

/** The matter that words name: the one that has all of them. When several do, or none has them all, the nearest to choose from. */
export function matterMeant(words: string, matters: readonly MatterNames[]): { is: WordsMatter | null; could: WordsMatter[] } {
  const said = matterWords(words);
  if (!said.length) return { is: null, could: [] };
  const plain = ({ id, name, clientName }: MatterNames): WordsMatter => ({ id, name, clientName });
  const scored = matters.map((m) => {
    const has = new Set(wordsOf([m.name, m.number, m.clientName, ...m.also].join(" ")));
    return { m, share: said.filter((w) => has.has(w)).length / said.length };
  });
  const best = Math.max(0, ...scored.map((s) => s.share));
  if (!best) return { is: null, could: [] };
  const top = scored.filter((s) => s.share === best).map((s) => s.m);
  // A closed matter only when no open one is as near.
  const open = top.filter((m) => !m.closed);
  const near = open.length ? open : top;
  const same = near.filter((m) => fold(m.name) === fold(words.trim()));
  const is = best < 1 ? null : near.length === 1 ? near[0]! : same.length === 1 ? same[0]! : null;
  return is ? { is: plain(is), could: [] } : { is: null, could: near.slice(0, CHOICES).map(plain) };
}

const list = (all: readonly string[], type: "conjunction" | "disjunction" = "conjunction") => new Intl.ListFormat("en-US", { type }).format(all);

/** The colleagues that names name, but for the person making the event, and what to say of the names that are nobody's. */
export function guestsMeant(names: readonly string[], people: readonly { id: string; name: string }[], me: string): { guests: { id: string; name: string }[]; notes: string[] } {
  const guests: { id: string; name: string }[] = [];
  const outside: string[] = [];
  const notes: string[] = [];
  for (const name of new Set(names)) {
    const all = named(name, people, (p) => p.name);
    const them = all.filter((p) => p.id !== me);
    if (!all.length) outside.push(`“${name}”`);
    else if (them.length > 1) notes.push(`“${name}” could be ${list(them.map((p) => p.name), "disjunction")}. Add the right one as a guest.`);
    else if (them[0] && !guests.some((g) => g.id === them[0]!.id)) guests.push({ id: them[0].id, name: them[0].name });
  }
  if (outside.length) notes.push(`${list(outside)} ${outside.length === 1 ? "isn't" : "aren't"} at the firm, so there's no invitation for them.`);
  return { guests, notes };
}

/* ───────────────────────────── the whole of it ───────────────────────────── */

/** What a model found in the words, each part copied out as it was typed. */
export interface WordsFound {
  kind: WordsKind;
  title: string;
  when: string | null;
  length: string | null;
  place: string | null;
  people: string[];
  about: string | null;
  repeats: string | null;
  details: string[];
  /** Words that none of these took up. */
  left: string[];
}

export interface WordsContext {
  people: readonly { id: string; name: string }[];
  me: string;
  /** Every matter the words may name. Null when the event is on one already. */
  matters: readonly MatterNames[] | null;
  now: Date;
  timeZone: string;
}

const DATED = new Set<WordsKind>(["deadline", "hearing", "deposition"]);

/** The event that the words come to. */
export function eventInWords(found: WordsFound, { people, me, matters, now, timeZone }: WordsContext): EventInWords {
  const { kind } = found;
  const { when, notes } = whenInWords(found.when, found.length, now, timeZone);
  const details = [...found.details];
  if (when.start === LAST_MINUTE) {
    // The end of the day is the whole day.
    Object.assign(when, { start: null, end: null });
    details.unshift("By 11:59 PM");
    if (kind !== "deadline") notes.push("An event can't start at 11:59 PM, so that's in its description.");
  }
  if (when.day && DATED.has(kind) && /^S/.test(weekday(when.day))) notes.push(`${dateSaid(when.day)} is a ${weekday(when.day)}.`);
  const meant = matters && found.about ? matterMeant(found.about, matters) : { is: null, could: [] };
  if (matters && found.about && !meant.is && !meant.could.length) notes.push(`Spector found no matter for “${found.about}”.`);
  const who = guestsMeant(found.people, people, me);
  if (kind === "deadline") {
    if (who.guests.length) notes.push(`A deadline has no guests, so ${list(who.guests.map((g) => g.name))} ${who.guests.length === 1 ? "isn't" : "aren't"} added. Choose who's responsible yourself.`);
  } else notes.push(...who.notes);
  if (found.repeats) notes.push(`This is one event. Set how it repeats (“${found.repeats}”) yourself.`);
  if (found.left.length) notes.push(`Not used: ${list(found.left.map((w) => `“${w}”`))}.`);
  return { kind, title: found.title, when, location: found.place, description: details.join("; ") || null, matter: meant.is, matters: meant.could, guests: kind === "deadline" ? [] : who.guests, notes };
}
