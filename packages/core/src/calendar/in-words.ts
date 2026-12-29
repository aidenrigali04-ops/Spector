import { zonedParts } from "../crm/time";
import { fold } from "../crm/search";
import { minutesSaid, MONTH, timeOn, WEEKDAY, withoutClock, workDay } from "../docs/hand-on";
import { named } from "../messages/search";
import type { EventKind } from "./event-input";
import { clockLabel, fullDate } from "./format";
import { hoursIn, LAST_MINUTE } from "./hours-in-words";
import { addDays } from "./week";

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
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const today = (now: Date, timeZone: string) => zonedParts(now, timeZone).date;
const A_WEEKDAY = new RegExp(`\\b(?:${WEEKDAY})\\b`, "gi");
/** A date as it's written: "January 8", "8 January 2027", "1/8/27", "2027-01-08", "the 8th", "Friday 8th". */
const DATE = new RegExp(
  `\\b(?:${MONTH})\\.?\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+(?:19|20)\\d{2})?(?![\\w:])|(?<![\\w:/.-])\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\b\\.?(?:,?\\s+(?:19|20)\\d{2}\\b)?|(?<![\\w/.-])(?:\\d{1,2}/\\d{1,2}(?:/\\d{2}(?:\\d{2})?)?|\\d{4}-\\d{2}-\\d{2})(?![\\w/-])|(?<![\\w:/.-])(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)\\b(?!\\s+(?:of\\s+)?(?:${MONTH})\\b)`,
  "gi",
);
/** "10 January 8": which of the two numbers is the day can't be told. */
const TWO_DAYS = new RegExp(`(?<![\\w:/.-])\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH})\\b\\.?\\s+\\d{1,2}(?!\\d)`, "i");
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
const FILLER = /^(?:on|at|for|the|this|around|about|by|in|from|and|to|of|a|an|next|our|due|coming|starting|every|each)$/i;
/** A day counted from another, which a day beside it isn't: "the Friday before January 15", "a week from Friday". */
const FROM_ANOTHER = /\bafter\b|\b(?:days?|weeks?|months?|years?)\s+(?:before|from|of)\b/i;
const EARLIER = /\b(?:before|until|till)\b/i;
const A_WEEK = /\b(this|next)\s+week\b/i;

/** "Friday next week": that weekday of the week after this one, from Monday. Null for a Sunday, which either week may begin or end with. */
function inWeek(weekday: string, week: string, from: string): string | null {
  const [is, on] = [new Date(`${from}T00:00:00Z`).getUTCDay(), DAYS.findIndex((d) => d.slice(0, 3).toLowerCase() === weekday.slice(0, 3).toLowerCase())];
  return is && on > 0 ? addDays(from, on - is + (/^next/i.test(week) ? 7 : 0)) : null;
}

/**
 * The day that words come to, without their hours, and what in them says something more. A date says it over a weekday
 * beside it. One without its year that has gone by is next year's: a calendar is for what's to come.
 */
function dayMeant(words: string, now: Date, timeZone: string): { day: string | null; rest: string; note?: string } {
  const plain = words.replace(/\bthe\s+day\s+after\s+tomorrow\b/gi, "in 2 days").replace(/\bin\s+([a-z]+)(?=\s+(?:days?|weeks?)\b)/gi, (all, n: string) => (COUNTS[n.toLowerCase()] ? `in ${COUNTS[n.toLowerCase()]}` : all));
  const dates = plain.match(DATE) ?? [];
  const weekdays = plain.match(A_WEEKDAY) ?? [];
  const left = plain.replace(DATE, " ").replace(BESIDE_A_DAY, " ").replace(A_WEEKDAY, " ");
  const rest = (left.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !FILLER.test(w)).join(" ");
  const none = { day: null, rest };
  if (dates.length > 1 || (!dates.length && weekdays.length > 1) || TWO_DAYS.test(plain) || FROM_ANOTHER.test(plain)) return none;
  const [date] = dates;
  const from = today(now, timeZone);
  if (!date) {
    const week = A_WEEK.exec(plain);
    // A week isn't a day of it.
    if (week) return { day: weekdays.length ? inWeek(weekdays[0]!, week[1]!, from) : null, rest };
    // Nor is "in two weeks" a Friday.
    if (weekdays.length && /\bin\s+(?:an?|\d+)\s+(?:days?|weeks?)\b/i.test(plain)) return none;
    return { day: workDay({ words: plain.replace(/\b(?:every|each)\s+/gi, ""), inText: null }, now, timeZone), rest };
  }
  if (weekdays.length && EARLIER.test(plain)) return none;
  const nth = /^(?:the\s+)?(\d+)(?:st|nd|rd|th)$/i.exec(date);
  if (nth) return { day: dayOfMonth(Number(nth[1]), from), rest };
  const day = workDay({ words: date.replace(/\bthe\s+/i, "").replace(DAY_FIRST, "$2 $1$3"), inText: null }, now, timeZone);
  if (!day || day >= from || /\d{4}|\/\d+\//.test(date)) return { day, rest };
  const next = `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
  return real(next) ? { day: next, rest, note: `${dateSaid(day)} has gone by, so this is ${fullDate(next)}.` } : none;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (day: string) => DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
const dateSaid = (day: string) => new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

const LATE = "It would go on past midnight, so it ends at midnight here. Set the end yourself.";

/** What words for when come to, and what of them can't be told. `length` is the words for how long. */
export function whenInWords(words: string | null, length: string | null, now: Date, timeZone: string, kind: WordsKind = "meeting"): { when: WordsWhen; notes: string[] } {
  const minutes = length === null ? null : minutesSaid(length);
  const notes: string[] = [];
  if (length !== null && minutes === null) notes.push(`“${length}” isn't a length Spector can work out.`);
  if (!words) return { when: { day: null, start: null, end: null, minutes }, notes };
  const is = today(now, timeZone);
  const hours = hoursIn(words, { today: is, due: kind === "deadline", isADay: (around) => dayMeant(around, now, timeZone).day !== null });
  if (hours.either) return { when: { day: null, start: null, end: null, minutes }, notes: [...notes, ...hours.notes] };
  const left = withoutClock(hours.words);
  const meant = dayMeant(left, now, timeZone);
  const { day, time, notes: clocks } = hours.starts ? timeOn(hours.words, meant.day, now, timeZone, "your calendar's") : { day: meant.day, time: null, notes: [] };
  notes.push(...hours.notes, ...clocks);
  if (!day && (left.match(/[\p{L}\p{N}]+/gu) ?? []).some((w) => !FILLER.test(w))) notes.push(`“${left}” isn't a day Spector can work out, so the day hasn't changed.`);
  else if (meant.rest && !hours.unclear) notes.push(`Spector read only part of “${words}”. Check the day and the time.`);
  const start = time && minuteOf(time.from);
  if (day) {
    const named = left.match(A_WEEKDAY)?.map((w) => DAYS.find((d) => d.slice(0, 3).toLowerCase() === w.slice(0, 3).toLowerCase())) ?? [];
    if (meant.note) notes.push(meant.note);
    if (named.length === 1 && meant.day && named[0] !== weekday(meant.day)) notes.push(`${dateSaid(meant.day)} is a ${weekday(meant.day)}, not a ${named[0]}. Check the day.`);
    if (day < is) notes.push("That day has gone by.");
    else if (day === is && start !== null && start < minuteOf(zonedParts(now, timeZone).time)) notes.push(`${clockLabel(start)} has gone by today.`);
  }
  if (start === null) return { when: { day, start: null, end: null, minutes }, notes };
  if (hours.end !== null) {
    // An end past midnight on this calendar's clock comes back as the last minute.
    const end = time!.to === "23:59" ? DAY_MINUTES : minuteOf(time!.to);
    if (minutes !== null && minutes !== end - start) notes.push(`“${length}” isn't how long that is. Check the end.`);
    return { when: { day, start, end, minutes: null }, notes };
  }
  if (minutes !== null && start + minutes > DAY_MINUTES) notes.push(LATE);
  return { when: { day, start, end: Math.min(start + (minutes ?? 60), DAY_MINUTES), minutes: null }, notes };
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

/** What to say of a length that the words give with no hour, where the event at `slot` can't take it. */
export function lengthInWords({ kind, when: { start, minutes } }: Pick<EventInWords, "kind" | "when">, slot: Slot): string[] {
  if (start !== null || minutes === null) return [];
  if (kind === "deadline" || slot.allDay) return [`${kind === "deadline" ? "A deadline" : "It"} takes the whole day here, so how long it is wasn't used.`];
  return slot.start + minutes > DAY_MINUTES ? [LATE] : [];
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
/** Words that many a matter's name has. By themselves they fit one matter only for want of another. */
const EVERYDAY = new Set(
  "acquisition agreement appeal arbitration audit bankruptcy board business claim closing commercial compliance construction contract contracts custody defense dispute divorce due diligence easement employment estate eviction financing formation general guardianship immigration injury insurance investigation lease license licensing litigation loan mediation merger mortgage motor negotiation office partnership patent permit personal plan policy probate property purchase real refinancing renewal review sale sales settlement tax tenant title trademark transaction transfer trust vehicle will wills zoning".split(" "),
);

/** The words that say which matter it is, as they're looked for. */
export const matterWords = (words: string): string[] => [...new Set(wordsOf(words))].filter((w) => !ANY_MATTER.has(w));

/** The matters that have the most of these words, how many that is, and whether any of the words says more than the kind of matter. */
export function nearestMatters<M extends Pick<MatterNames, "name" | "number" | "clientName" | "also">>(words: readonly string[], matters: readonly M[]): { near: M[]; shared: number; telling: boolean } {
  const scored = matters.map((m) => {
    const has = new Set(wordsOf([m.name, m.number, m.clientName, ...m.also].join(" ")));
    return { m, has: words.filter((w) => has.has(w)) };
  });
  const shared = Math.max(0, ...scored.map((s) => s.has.length));
  const top = shared ? scored.filter((s) => s.has.length === shared) : [];
  return { near: top.map((s) => s.m), shared, telling: top.some((s) => s.has.some((w) => !EVERYDAY.has(w))) };
}

/** The matter that words name: the one that has all of them. When several do, or none has them all, the nearest to choose from. */
export function matterMeant(words: string, matters: readonly MatterNames[]): { is: WordsMatter | null; could: WordsMatter[]; /** As many more that it could be. */ more: number } {
  const said = matterWords(words);
  const none = { is: null, could: [], more: 0 };
  if (!said.length) return none;
  const plain = ({ id, name, clientName }: MatterNames): WordsMatter => ({ id, name, clientName });
  const { near: top, shared, telling } = nearestMatters(said, matters);
  if (!shared) return none;
  // A closed matter only when no open one is as near.
  const open = top.filter((m) => !m.closed);
  const near = open.length ? open : top;
  const same = near.filter((m) => fold(m.name) === fold(words.trim()));
  // "The dispute" is asked about, though there's one: they may mean another that isn't here.
  const is = shared < said.length ? null : same.length === 1 ? same[0]! : near.length === 1 && telling ? near[0]! : null;
  return is ? { ...none, is: plain(is) } : { is: null, could: near.slice(0, CHOICES).map(plain), more: Math.max(0, near.length - CHOICES) };
}

const list = (all: readonly string[], type: "conjunction" | "disjunction" = "conjunction") => new Intl.ListFormat("en-US", { type }).format(all);

/** Whether a name is somebody's, by whole words of theirs in a row, the last of which may be an initial: "Sam", "Sam R". */
function isTheirs(name: string, theirs: string): boolean {
  const [said, words] = [wordsOf(name), wordsOf(theirs)];
  return said.length > 0 && words.some((_, i) => said.every((w, k) => words[i + k] === w || (k > 0 && k === said.length - 1 && w.length === 1 && words[i + k]?.startsWith(w))));
}

/**
 * The colleagues that names name, but for the person making the event, and what to say of the names that are nobody's.
 * Whoever's name only begins like one is asked about, not invited: "Will" isn't Nora Williams.
 */
export function guestsMeant(names: readonly string[], people: readonly { id: string; name: string }[], me: string): { guests: { id: string; name: string }[]; notes: string[]; /** The names that found no one, as they were typed. */ unfound: string[] } {
  const guests: { id: string; name: string }[] = [];
  const [outside, unfound]: [string[], string[]] = [[], []];
  const notes: string[] = [];
  for (const name of new Set(names)) {
    const whole = people.filter((p) => isTheirs(name, p.name));
    const all = whole.length ? whole : named(name, people, (p) => p.name);
    const them = all.filter((p) => p.id !== me);
    if (whole.length && them.length < 2) {
      if (them[0] && !guests.some((g) => g.id === them[0]!.id)) guests.push({ id: them[0].id, name: them[0].name });
      continue;
    }
    unfound.push(name);
    if (!them.length) outside.push(`“${name}”`);
    else notes.push(`“${name}” could be ${list(them.map((p) => p.name), "disjunction")}. Add ${them.length > 1 ? "the right one as a guest" : "them as a guest if so"}.`);
  }
  if (outside.length) notes.push(`${list(outside)} ${outside.length === 1 ? "isn't" : "aren't"} at the firm, so there's no invitation for them.`);
  return { guests, notes, unfound };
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
  /** Every matter the words may name. When the event is on one already, that one. */
  matters: readonly MatterNames[];
  /** The matter the event is on already, which stays. */
  on?: string | null;
  /** The kind the person has chosen, which stays too. */
  chose?: WordsKind | null;
  now: Date;
  timeZone: string;
}

const DATED = new Set<WordsKind>(["deadline", "hearing", "deposition"]);

const KINDS: Record<WordsKind, string> = { meeting: "an event", deadline: "a deadline", hearing: "a hearing", deposition: "a deposition", consultation: "a consultation" };
const EACH = /\b(?:every|each)\b/i;

/** The event that the words come to. */
export function eventInWords(found: WordsFound, { people, me, matters, on = null, chose = null, now, timeZone }: WordsContext): EventInWords {
  const kind = chose ?? found.kind;
  const { when, notes } = whenInWords(found.when, found.length, now, timeZone, kind);
  if (chose && found.kind !== chose && found.kind !== "meeting") notes.unshift(`It reads like ${KINDS[found.kind]}. You chose ${KINDS[chose]}, so that stays.`);
  const details = [...found.details];
  if (when.start === LAST_MINUTE) {
    // The end of the day is the whole day.
    Object.assign(when, { start: null, end: null });
    details.unshift("By 11:59 PM");
    if (kind !== "deadline") notes.push("An event can't start at 11:59 PM, so that's in its description.");
  }
  if (when.day && DATED.has(kind) && /^S/.test(weekday(when.day))) notes.push(`${dateSaid(when.day)} is a ${weekday(when.day)}.`);
  const meant = found.about ? matterMeant(found.about, matters) : { is: null, could: [], more: 0 };
  const names = found.about !== null && matterWords(found.about).length > 0;
  if (on) {
    if (names && !meant.is && meant.could[0]?.id !== on) notes.push(`It stays on the matter you chose, so “${found.about}” wasn't used.`);
  } else if (names && !meant.is && !meant.could.length) notes.push(`Spector found no matter for “${found.about}”.`);
  else if (meant.more) notes.push(`“${found.about}” fits ${meant.more} more. If it's none of these, choose the matter yourself.`);
  const who = guestsMeant(found.people, people, me);
  if (kind === "deadline") {
    const left = [...who.guests.map((g) => g.name), ...who.unfound.filter((name) => !fold(found.title).includes(fold(name))).map((name) => `“${name}”`)];
    if (left.length) notes.push(`A deadline has no guests, so ${list(left)} ${left.length === 1 ? "isn't" : "aren't"} added. Choose who's responsible yourself.`);
  } else notes.push(...who.notes);
  const repeats = found.repeats ?? (found.when && EACH.test(found.when) ? found.when : null);
  if (repeats) notes.push(`This is one event. Set how it repeats (“${repeats}”) yourself.`);
  if (found.left.length) notes.push(`Not used: ${list(found.left.map((w) => `“${w}”`))}.`);
  return { kind, title: found.title, when, location: found.place, description: details.join("; ") || null, matter: on ? null : meant.is, matters: on ? [] : meant.could, guests: kind === "deadline" ? [] : who.guests, notes };
}
