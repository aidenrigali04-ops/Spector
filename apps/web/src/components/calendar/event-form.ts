import {
  addDays,
  countFrom,
  DEFAULT_DECLINE_NOTE,
  EVENT_KINDS,
  followDay,
  isCalendarDate,
  MAX_GUESTS,
  parseRule,
  ruleText,
  zonedParts,
  zonedTime,
  type EventInput,
  type EventInWords,
  type EventKind,
  type Slot,
} from "@spector/core";
import type { EditableEvent } from "@/server/calendar/event";
import type { Guest, Named } from "@/server/calendar/week";

/*
 * The event editor's fields (M2, Slice 2). An event is edited as dates and clock times in its own zone, as Google
 * Calendar's editor does: a new zone keeps the clock times and moves the moment. An all-day event shows its last
 * day, though it is stored as the day after.
 */

/** An event the editor opens: a saved one, or a new one with no id yet. */
export type EditorEvent = Omit<EditableEvent, "id"> & { id: string | null };

export interface EventForm {
  kind: EventKind;
  title: string;
  allDay: boolean;
  startDay: string;
  /** "14:00"; kept while all-day is on, so turning it off brings the times back. */
  startTime: string;
  endDay: string;
  endTime: string;
  timeZone: string;
  location: string;
  videoUrl: string;
  description: string;
  court: string;
  judge: string;
  courtroom: string;
  deponent: string;
  courtReporter: string;
  visibility: EditableEvent["visibility"];
  /** The event's matter; its client comes with it. */
  matter: { id: string; name: string; clientName: string } | null;
  /** A client the event is for when it has no matter. */
  client: Named | null;
  /** A deadline's (Slice 3): its responsible attorney (the organizer until changed) and backup ("" for none). */
  responsibleId: string;
  backupId: string;
  rule: string;
  triggerEvent: string;
  triggerDate: string;
  /** The count as typed, in days; `countBefore` counts back from the trigger. */
  countDays: string;
  countBefore: boolean;
  /** Slice 7a: critical waits for a second attorney's check; a count makes it critical. */
  critical: boolean;
  jurisdiction: string;
  triggerSource: string;
  /** The guests (Slice 4a), with the answers they've given; a new one is awaiting until it's saved. */
  guests: Guest[];
  /** An out of office's: whether it declines invitations, and what it says. */
  declineInvites: boolean;
  declineNote: string;
  /** How it repeats (Slice 4b), as RRULE text; "" when it doesn't. */
  recurrence: string;
  /** The start as it last was whole, while the start field is blank on its way to a new value. */
  lastStart?: { day: string; time: string };
}

/** The raw input the actions parse (`parseEventInput`). */
export type RawEventInput = { [K in keyof EventInput]: EventInput[K] | null } & Record<string, unknown>;

const DAY_MINUTES = 24 * 60;
const HALF_HOUR = 30 * 60_000;
const HOUR = 60 * 60_000;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
/** Whole days from one date to another. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / (DAY_MINUTES * 60_000));

export function formOf(e: EditorEvent): EventForm {
  const when = e.allDay
    ? { startDay: e.startDate!, startTime: "09:00", endDay: addDays(e.endDate!, -1), endTime: "10:00" }
    : (() => {
        const start = zonedParts(new Date(e.startsAt!), e.timeZone);
        const end = zonedParts(new Date(e.endsAt!), e.timeZone);
        return { startDay: start.date, startTime: start.time, endDay: end.date, endTime: end.time };
      })();
  return {
    kind: e.kind,
    title: e.title,
    allDay: e.allDay,
    ...when,
    timeZone: e.timeZone,
    location: e.location ?? "",
    videoUrl: e.videoUrl ?? "",
    description: e.description ?? "",
    court: e.court ?? "",
    judge: e.judge ?? "",
    courtroom: e.courtroom ?? "",
    deponent: e.deponent ?? "",
    courtReporter: e.courtReporter ?? "",
    visibility: e.visibility,
    matter: e.matter ? { id: e.matter.id, name: e.matter.name, clientName: e.client?.name ?? "" } : null,
    client: e.matter ? null : e.client,
    responsibleId: e.deadline?.responsible.id ?? e.organizer.id,
    backupId: e.deadline?.backup?.id ?? "",
    rule: e.deadline?.rule ?? "",
    triggerEvent: e.deadline?.triggerEvent ?? "",
    triggerDate: e.deadline?.triggerDate ?? "",
    countDays: e.deadline?.countDays ? String(Math.abs(e.deadline.countDays)) : "",
    countBefore: (e.deadline?.countDays ?? 0) < 0,
    critical: e.deadline?.critical ?? false,
    jurisdiction: e.deadline?.jurisdiction ?? "",
    triggerSource: e.deadline?.triggerSource ?? "",
    guests: e.guests,
    declineInvites: e.declineInvites ?? true,
    declineNote: e.declineNote ?? DEFAULT_DECLINE_NOTE,
    recurrence: e.repeat ?? "",
  };
}

/** The count as the form has it, signed, or null when there's none. Whatever doesn't read goes to the parser as it is. */
/** Whether the form counts the date from a trigger: then the deadline is critical. */
export function isCounted(f: EventForm): boolean {
  return signedCount(f) !== null;
}

function signedCount(f: EventForm): number | null {
  const typed = f.countDays.trim();
  if (!typed) return null;
  const n = Number(typed);
  return Number.isNaN(n) ? Number.NaN : f.countBefore ? -n : n;
}

/** Where the count from the trigger lands, when both read: the date and whether it was moved off a weekend. */
export function countedDue(f: EventForm): { date: string; rolled: boolean } | null {
  const n = signedCount(f);
  if (n === null || !Number.isInteger(n) || n === 0 || Math.abs(n) > 999 || !isCalendarDate(f.triggerDate)) return null;
  return countFrom(f.triggerDate, n);
}

/** The form with its count from the trigger applied: the deadline moves to the counted day, keeping its length. */
export function withCount(f: EventForm): EventForm {
  const due = countedDue(f);
  return due && due.date !== f.startDay ? withStart(f, due.date, f.startTime) : f;
}

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const WEEKDAY_YEAR = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "Fri, Dec 11", or "Fri, Dec 11, 2026" with its year. */
export function dayLabel(date: string, year = false): string {
  return (year ? WEEKDAY_YEAR : WEEKDAY).format(new Date(`${date}T12:00:00Z`));
}

/**
 * Where the count puts the deadline, in words, when it reads: "Falls on Fri, Dec 11, 2026, 21 days after Motion
 * served." A weekend says so: "Lands on Sat, Dec 12, so it falls on Mon, Dec 14, 2026, …".
 */
export function countHint(f: EventForm): string | null {
  const due = countedDue(f);
  const n = signedCount(f);
  if (!due || n === null) return null;
  const days = Math.abs(n);
  const counted = `${days} ${days === 1 ? "day" : "days"} ${n < 0 ? "before" : "after"} ${f.triggerEvent.trim() || "the trigger"}`;
  const falls = `falls on ${dayLabel(due.date, true)}, ${counted}.`;
  return due.rolled ? `Lands on ${dayLabel(addDays(f.triggerDate, n))}, so it ${falls}` : `F${falls.slice(1)}`;
}

/** A moment from a date and a clock time in a zone, or null when either is blank. */
function at(day: string, time: string, timeZone: string): string | null {
  return isCalendarDate(day) && CLOCK.test(time) ? zonedTime(day, time, timeZone) : null;
}

export function inputOf(f: EventForm): RawEventInput {
  const blank = (text: string) => text.trim() || null;
  return {
    kind: f.kind,
    title: f.title,
    allDay: f.allDay,
    ...(f.allDay
      ? { startsAt: null, endsAt: null, startDate: f.startDay || null, endDate: isCalendarDate(f.endDay) ? addDays(f.endDay, 1) : null }
      : { startsAt: at(f.startDay, f.startTime, f.timeZone), endsAt: at(f.endDay, f.endTime, f.timeZone), startDate: null, endDate: null }),
    timeZone: f.timeZone,
    location: blank(f.location),
    videoUrl: blank(f.videoUrl),
    description: blank(f.description),
    court: blank(f.court),
    judge: blank(f.judge),
    courtroom: blank(f.courtroom),
    deponent: blank(f.deponent),
    courtReporter: blank(f.courtReporter),
    visibility: f.visibility,
    matterId: f.matter?.id ?? null,
    // The database fills a matter's client in; a client on its own is sent as it is.
    clientId: f.matter ? null : (f.client?.id ?? null),
    responsibleId: f.responsibleId || null,
    backupId: f.backupId || null,
    rule: blank(f.rule),
    triggerEvent: blank(f.triggerEvent),
    triggerDate: f.triggerDate || null,
    countDays: signedCount(f),
    critical: f.critical || signedCount(f) !== null,
    jurisdiction: blank(f.jurisdiction),
    triggerSource: blank(f.triggerSource),
    // The parser keeps guests for an event that takes them, and the declining for an out of office.
    guestIds: f.guests.map((g) => g.id),
    declineInvites: f.declineInvites,
    declineNote: blank(f.declineNote),
    recurrence: f.recurrence || null,
  };
}

/**
 * The form with a new start, the end moved with it so the event keeps its length, and its repeat with it ("Weekly on
 * Tuesday" follows the start to Wednesday). A start cleared on its way to a new value (the hour backspaced, then
 * retyped) measures the length from the start it last had.
 */
export function withStart(f: EventForm, day: string, time: string): EventForm {
  const moved = moveStart(f, day, time);
  const from = isCalendarDate(f.startDay) ? f.startDay : f.lastStart?.day;
  const rule = f.recurrence ? parseRule(f.recurrence) : null;
  if (!rule || !from || !isCalendarDate(moved.startDay) || from === moved.startDay) return moved;
  return { ...moved, recurrence: ruleText(followDay(rule, from, moved.startDay)) };
}

/**
 * Whether the person changed the repeat, rather than it only following a new start day: a series' occurrence moved
 * to Thursday still offers "This event", where a new rule is for the series.
 */
export function ruleChanged(initial: EventForm, f: EventForm): boolean {
  if (f.recurrence === initial.recurrence) return false;
  const rule = initial.recurrence ? parseRule(initial.recurrence) : null;
  if (!rule || !f.recurrence || !isCalendarDate(initial.startDay) || !isCalendarDate(f.startDay)) return true;
  return ruleText(followDay(rule, initial.startDay, f.startDay)) !== f.recurrence;
}

function moveStart(f: EventForm, day: string, time: string): EventForm {
  const whole = (d: string, t: string) => isCalendarDate(d) && (f.allDay || CLOCK.test(t));
  const from = whole(f.startDay, f.startTime) ? { day: f.startDay, time: f.startTime } : f.lastStart;
  if (!whole(day, time)) return { ...f, startDay: day, ...(f.allDay ? {} : { startTime: time }), lastStart: from };
  const rest: EventForm = { ...f };
  delete rest.lastStart;
  if (f.allDay) {
    const days = from && isCalendarDate(f.endDay) ? Math.max(daysBetween(from.day, f.endDay), 0) : 0;
    return { ...rest, startDay: day, endDay: addDays(day, days) };
  }
  const was =
    from && isCalendarDate(f.endDay) && CLOCK.test(from.time) && CLOCK.test(f.endTime)
      ? daysBetween(from.day, f.endDay) * DAY_MINUTES + minutesOf(f.endTime) - minutesOf(from.time)
      : 0;
  const length = was > 0 ? was : 60;
  const end = minutesOf(time) + length;
  return { ...rest, startDay: day, startTime: time, endDay: addDays(day, Math.floor(end / DAY_MINUTES)), endTime: clockOf(end % DAY_MINUTES) };
}

/** The week to go back to: the event's first day on the firm's clocks. */
export function returnDay(e: { allDay: boolean; startsAt: string | null; startDate: string | null }, timeZone: string): string {
  return e.allDay ? e.startDate! : zonedParts(new Date(e.startsAt!), timeZone).date;
}

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** The guests an address names (`?guest=` once each), in its order: firm members only, once each, never the organizer. */
function guestsNamed(value: string | string[] | undefined, members: Named[], organizerId: string): Guest[] {
  const byId = new Map(members.map((m) => [m.id, m.name]));
  const ids = [...new Set([value ?? []].flat())].filter((id) => id !== organizerId && byId.has(id)).slice(0, MAX_GUESTS);
  return ids.map((id) => ({ id, name: byId.get(id)!, response: "needs_action", note: null }));
}

/**
 * A new event from the new-event page's address (`?start=&end=&allDay=&title=&kind=&location=`), which quick
 * create's More options and the c key fill in. What's missing or doesn't read starts at the next half hour, for
 * an hour, on the firm's clocks.
 */
export function newEvent(
  params: Record<string, string | string[] | undefined>,
  now: Date,
  timeZone: string,
  organizer: Named,
  /** The firm's members: the address's guests are found among them, and anyone else is left out. */
  members: Named[] = [],
): EditorEvent {
  const kind = EVENT_KINDS.find((k) => k === one(params.kind)) ?? "meeting";
  const allDay = one(params.allDay) === "true";
  const start = one(params.start);
  const end = one(params.end);
  let when: Pick<EditorEvent, "startsAt" | "endsAt" | "startDate" | "endDate">;
  if (allDay) {
    const first = isCalendarDate(start) ? start : zonedParts(now, timeZone).date;
    const after = isCalendarDate(end) && end > first ? end : addDays(first, 1);
    when = { startsAt: null, endsAt: null, startDate: first, endDate: after };
  } else {
    const s = start ? Date.parse(start) : Number.NaN;
    const e = end ? Date.parse(end) : Number.NaN;
    const ok = !Number.isNaN(s) && !Number.isNaN(e) && e > s;
    const from = ok ? s : Math.ceil(now.getTime() / HALF_HOUR) * HALF_HOUR;
    when = { startsAt: new Date(from).toISOString(), endsAt: new Date(ok ? e : from + HOUR).toISOString(), startDate: null, endDate: null };
  }
  return {
    id: null,
    kind,
    title: (one(params.title) ?? "").slice(0, 300),
    allDay,
    ...when,
    timeZone,
    location: one(params.location)?.slice(0, 500) || null,
    videoUrl: null,
    description: one(params.description)?.slice(0, 10_000) || null,
    court: null,
    judge: null,
    courtroom: null,
    deponent: null,
    courtReporter: null,
    visibility: "default",
    client: null,
    matter: null,
    organizer,
    deadline: null,
    guests: guestsNamed(params.guest, members, organizer.id),
    myResponse: null,
    declineInvites: null,
    declineNote: null,
    canEdit: true,
    seriesId: null,
    occurrence: null,
    repeat: null,
    firstOccurrence: false,
  };
}

/**
 * A copy of an event for the editor, as Google's Duplicate makes one (Slice 6): every field, its rule too, on the
 * person's own calendar. Its guests come with it, asked afresh, and its organizer becomes one when it wasn't theirs.
 * A deadline isn't copied: it's counted from a trigger.
 */
export function copyOf(e: EditableEvent, organizer: Named): EditorEvent | null {
  if (e.kind === "deadline") return null;
  const asked = (g: { id: string; name: string }) => ({ id: g.id, name: g.name, response: "needs_action" as const, note: null });
  const guests = e.guests.filter((g) => g.id !== organizer.id).map(asked);
  if (e.organizer.id !== organizer.id && !guests.some((g) => g.id === e.organizer.id)) guests.unshift(asked(e.organizer));
  // A copy has no single changes of its own.
  const fields: EditableEvent = { ...e };
  delete fields.singleChanges;
  return {
    ...fields,
    id: null,
    organizer,
    guests,
    myResponse: null,
    canEdit: true,
    seriesId: null,
    occurrence: null,
    firstOccurrence: false,
  };
}

/** Where the form has the event, on its first day; null while its start isn't whole. */
export function slotOf(f: EventForm): Slot | null {
  if (!isCalendarDate(f.startDay)) return null;
  if (f.allDay) return { allDay: true, day: f.startDay };
  if (!/^\d{2}:\d{2}$/.test(f.startTime)) return null;
  const start = minutesOf(f.startTime);
  const end = f.endDay === f.startDay && /^\d{2}:\d{2}$/.test(f.endTime) ? minutesOf(f.endTime) : DAY_MINUTES;
  return { allDay: false, day: f.startDay, start, end: end > start ? end : Math.min(start + 60, DAY_MINUTES) };
}

/** What was typed already, with what the words add. */
export const alsoSaid = (typed: string, more: string | null): string => [typed.trim(), more].filter(Boolean).join("; ");
export const alsoInvited = (guests: readonly Guest[], more: EventInWords["guests"]): Guest[] => [
  ...guests,
  ...more.filter((g) => !guests.some((x) => x.id === g.id)).map(({ id, name }): Guest => ({ id, name, response: "needs_action", note: null })),
];

/** The form filled in with an event read from words (in-words.tsx), at `to`. What the person had filled in stays. */
export function withWords(f: EventForm, event: EventInWords, to: Slot): EventForm {
  const { day, start, minutes } = event.when;
  // A day and no hours moves the event, which keeps its length: two days stay two.
  const onlyMoves = start === null && minutes === null && to.allDay === f.allDay;
  const moves = day !== null || start !== null || minutes !== null || to.allDay !== f.allDay;
  const midnight = !to.allDay && to.end >= DAY_MINUTES;
  return {
    ...(moves ? withStart(f, to.day, to.allDay ? f.startTime : clockOf(to.start)) : f),
    ...(moves && !onlyMoves ? { allDay: to.allDay, endDay: midnight ? addDays(to.day, 1) : to.day } : {}),
    ...(moves && !onlyMoves && !to.allDay ? { endTime: midnight ? "00:00" : clockOf(to.end) } : {}),
    kind: event.kind,
    title: event.title,
    location: f.location.trim() ? f.location : (event.location ?? ""),
    description: alsoSaid(f.description, event.description),
    // A matter found for an event that has a client already is one of theirs.
    ...(event.matter && !f.matter ? { matter: event.matter, client: null } : {}),
    guests: alsoInvited(f.guests, event.guests),
  };
}

/** What a time is made of: taken back together, or not at all. */
export const WHEN_FIELDS = ["allDay", "startDay", "startTime", "endDay", "endTime", "recurrence", "lastStart"] as const;

/**
 * A form as it's now, without what Spector filled in: each field is what it was, but for one the person has changed
 * since. The fields in `together` go back only when all of them are as they were filled in, and guests one by one.
 */
export function takenBack<F extends { guests: Guest[] }>(now: F, filled: F, before: F, together: readonly (keyof F)[] = []): F {
  const same = (key: keyof F) => now[key] === filled[key];
  const all = together.every(same);
  const back = { ...now };
  for (const key of Object.keys(filled) as (keyof F)[]) if (together.includes(key) ? all : same(key)) back[key] = before[key];
  const among = (guests: readonly Guest[], id: string) => guests.some((g) => g.id === id);
  return { ...back, guests: now.guests.filter((g) => among(before.guests, g.id) || !among(filled.guests, g.id)) };
}
