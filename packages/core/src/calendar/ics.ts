/*
 * M2 Calendar, slice 5d: iCalendar files (RFC 5545), read and written. Reading takes the events of a file another
 * calendar exported: single events, series whose rule Spector can repeat, their deleted dates (EXDATE) and their
 * changed occurrences (RECURRENCE-ID). Writing gives a calendar's events back the same way. Times are instants,
 * keys are an occurrence's original start (an instant, or a date for an all-day series), as in the events table.
 */
import { zonedParts, zonedTime } from "../crm/time";
import { parseRule, ruleText } from "./recurrence";
import type { CalendarId } from "./calendars";
import { addDays } from "./week";

export interface IcsEvent {
  /** The file's UID: the same event imported twice is found by it. */
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  /** ISO instants for a timed event; null for an all-day one. */
  startsAt: string | null;
  endsAt: string | null;
  /** YYYY-MM-DD for an all-day event, the end exclusive; null for a timed one. */
  startDate: string | null;
  endDate: string | null;
  /** The zone its times were set in. */
  timeZone: string;
  /** The rule, as Spector writes it, when it repeats. */
  recurrence: string | null;
  /** A series' occurrences deleted on their own, by key. */
  exdates: string[];
  /** A changed occurrence: the key of the one it stands for in its series (same UID). */
  recurrenceId: string | null;
  private: boolean;
}

/** The calendars a file can be made of: your own, Deadlines, and a matter's (a colleague's shows only busy times). */
export function icsExportable(calendar: CalendarId): boolean {
  return calendar === "me" || calendar === "deadlines" || calendar.startsWith("matter:");
}

export interface IcsRead {
  events: IcsEvent[];
  /** What wasn't taken, or was taken only in part, and why: "Board call: cancelled". */
  notes: string[];
}

/** The most events one file brings in. */
export const ICS_MAX_EVENTS = 2000;
/** The largest file read, in characters: under the 1 MB a server action takes, with room for its encoding. */
export const ICS_MAX_LENGTH = 800_000;

const LIMITS = { title: 300, location: 500, description: 10_000, uid: 255 };

/** Windows' names for zones, as Outlook writes them, for the zones a US firm meets most. */
const WINDOWS_ZONES: Record<string, string> = {
  "Eastern Standard Time": "America/New_York",
  "Central Standard Time": "America/Chicago",
  "Mountain Standard Time": "America/Denver",
  "US Mountain Standard Time": "America/Phoenix",
  "Pacific Standard Time": "America/Los_Angeles",
  "Alaskan Standard Time": "America/Anchorage",
  "Hawaiian Standard Time": "Pacific/Honolulu",
  "GMT Standard Time": "Europe/London",
  "W. Europe Standard Time": "Europe/Berlin",
  "Romance Standard Time": "Europe/Paris",
  "Tokyo Standard Time": "Asia/Tokyo",
  UTC: "UTC",
};

function knownZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** A TZID as a zone the browser knows, or null: IANA names, Outlook's Windows names, quoted or with a leading slash. */
export function icsZone(tzid: string | undefined): string | null {
  if (!tzid) return null;
  const name = tzid.replace(/^"|"$/g, "").replace(/^\//, "").trim();
  const zone = WINDOWS_ZONES[name] ?? name;
  return /^[A-Za-z]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(zone) && knownZone(zone) ? zone : null;
}

interface Line {
  name: string;
  params: Record<string, string>;
  value: string;
}

/** Lines unfolded (a line break followed by a space or tab continues the line), split into name, parameters, value. */
function lines(text: string): Line[] {
  const unfolded = text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "");
  const out: Line[] = [];
  for (const raw of unfolded.split("\n")) {
    if (!raw.trim()) continue;
    // The value starts at the first colon outside a quoted parameter value.
    let quoted = false;
    let colon = -1;
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === '"') quoted = !quoted;
      else if (raw[i] === ":" && !quoted) {
        colon = i;
        break;
      }
    }
    if (colon < 0) continue;
    const [name, ...rest] = splitOutsideQuotes(raw.slice(0, colon), ";");
    const params: Record<string, string> = {};
    for (const p of rest) {
      const eq = p.indexOf("=");
      if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
    }
    out.push({ name: name!.toUpperCase(), params, value: raw.slice(colon + 1) });
  }
  return out;
}

function splitOutsideQuotes(text: string, by: string): string[] {
  const parts: string[] = [];
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') quoted = !quoted;
    else if (text[i] === by && !quoted) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

const unescape = (v: string) => v.replace(/\\(n|N|,|;|\\)/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
const clip = (v: string, max: number) => (v.length > max ? v.slice(0, max) : v);

type When = { allDay: true; date: string } | { allDay: false; at: string };

/** A DATE or DATE-TIME value: a day; an instant in UTC; or a wall time on its TZID's clock, else on `fallback`'s. */
function when(line: Line, fallback: string): When | null {
  const v = line.value.trim();
  const day = /^(\d{4})(\d{2})(\d{2})/.exec(v);
  if (!day) return null;
  const date = `${day[1]}-${day[2]}-${day[3]}`;
  if (Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) return null;
  if (line.params.VALUE === "DATE" || /^\d{8}$/.test(v)) return { allDay: true, date };
  const time = /^\d{8}T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!time || Number(time[1]) > 23 || Number(time[2]) > 59) return null;
  if (time[4] === "Z") return { allDay: false, at: new Date(`${date}T${time[1]}:${time[2]}:${time[3]}Z`).toISOString() };
  const zone = icsZone(line.params.TZID) ?? fallback;
  return { allDay: false, at: new Date(zonedTime(date, `${time[1]}:${time[2]}`, zone)).toISOString() };
}

/** "PT1H30M", "P1D", "P1W": minutes, or null. */
function duration(v: string): number | null {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m || v.trim() === "P" || v.trim() === "PT") return null;
  const [, w, d, h, min] = m.map((x) => Number(x ?? 0));
  return (w! * 7 + d!) * 1440 + h! * 60 + min!;
}

/** A timed event given no end ends on Spector's smallest step, not at its start. */
const NO_END_MINUTES = 15;

/** The events in an iCalendar file, read on `fallbackZone` where a time names no zone. */
export function parseIcs(text: string, fallbackZone: string): IcsRead {
  const notes: string[] = [];
  if (text.length > ICS_MAX_LENGTH) return { events: [], notes: ["The file is too large to read. Export a shorter range and try again."] };
  const all = lines(text);
  if (!all.some((l) => l.name === "BEGIN" && l.value.trim().toUpperCase() === "VCALENDAR")) return { events: [], notes: ["This isn't a calendar file (.ics)."] };
  const calZone = icsZone(all.find((l) => l.name === "X-WR-TIMEZONE")?.value) ?? fallbackZone;
  const events: IcsEvent[] = [];
  let depth = 0;
  let current: Line[] | null = null;
  for (const l of all) {
    const component = l.value.trim().toUpperCase();
    if (l.name === "BEGIN") {
      if (component === "VEVENT" && current === null) {
        current = [];
        depth = 0;
      } else if (current !== null) depth++;
      continue;
    }
    if (l.name === "END") {
      if (current !== null && depth > 0) depth--;
      else if (current !== null && component === "VEVENT") {
        const read = readEvent(current, calZone);
        if (typeof read === "string") notes.push(read);
        else {
          if (read.note) notes.push(read.note);
          events.push(read.event);
        }
        current = null;
      }
      continue;
    }
    // A component inside an event (an alarm) isn't read.
    if (current !== null && depth === 0) current.push(l);
  }
  if (events.length > ICS_MAX_EVENTS) {
    notes.push(`Only the first ${ICS_MAX_EVENTS} events are imported.`);
    events.length = ICS_MAX_EVENTS;
  }
  return { events, notes };
}

function readEvent(props: Line[], zone: string): { event: IcsEvent; note?: string } | string {
  const get = (name: string) => props.find((p) => p.name === name);
  const title = clip(unescape(get("SUMMARY")?.value ?? "").trim(), LIMITS.title) || "(No title)";
  if ((get("STATUS")?.value ?? "").trim().toUpperCase() === "CANCELLED") return `${title}: cancelled, so not imported.`;
  const startLine = get("DTSTART");
  const start = startLine && when(startLine, zone);
  if (!start) return `${title}: no start time Spector can read, so not imported.`;
  const ownZone = (startLine && icsZone(startLine.params.TZID)) ?? zone;
  const endLine = get("DTEND");
  const end = endLine && when(endLine, zone);
  const minutes = get("DURATION") ? duration(get("DURATION")!.value) : null;
  const uid = clip((get("UID")?.value ?? "").trim(), LIMITS.uid);
  const base = {
    uid,
    title,
    description: clip(unescape(get("DESCRIPTION")?.value ?? "").trim(), LIMITS.description) || null,
    location: clip(unescape(get("LOCATION")?.value ?? "").trim(), LIMITS.location) || null,
    timeZone: ownZone,
    private: ["PRIVATE", "CONFIDENTIAL"].includes((get("CLASS")?.value ?? "").trim().toUpperCase()),
  };
  let times: Pick<IcsEvent, "allDay" | "startsAt" | "endsAt" | "startDate" | "endDate">;
  if (start.allDay) {
    const days = minutes !== null ? Math.max(1, Math.round(minutes / 1440)) : 1;
    const endDate = end && end.allDay && end.date > start.date ? end.date : addDays(start.date, days);
    times = { allDay: true, startsAt: null, endsAt: null, startDate: start.date, endDate };
  } else {
    const fallbackEnd = new Date(Date.parse(start.at) + (minutes ?? NO_END_MINUTES) * 60_000).toISOString();
    const endsAt = end && !end.allDay && end.at > start.at ? end.at : fallbackEnd;
    times = { allDay: false, startsAt: start.at, endsAt, startDate: null, endDate: null };
  }

  const key = (w: When | null): string | null => (w ? (w.allDay ? w.date : w.at) : null);
  const idLine = get("RECURRENCE-ID");
  const recurrenceId = idLine ? key(when(idLine, zone)) : null;
  let recurrence: string | null = null;
  let note: string | undefined;
  const rrule = get("RRULE")?.value;
  if (rrule && !recurrenceId) {
    // An end written as an instant ("UNTIL=20270101T045959Z") ends on that day on the event's own clock.
    const day = start.allDay ? start.date : zonedParts(new Date(start.at), ownZone).date;
    const normal = rrule.replace(/UNTIL=(\d{8})T(\d{6})Z/i, (_, d: string, t: string) => {
      const at = new Date(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4)}Z`);
      return `UNTIL=${zonedParts(at, ownZone).date.replaceAll("-", "")}`;
    }).replace(/;?WKST=[A-Z]{2}/i, "");
    const rule = parseRule(normal);
    if (rule && day) recurrence = ruleText(rule);
    else note = `${title}: repeats in a way Spector can't, so only its first time is imported.`;
  }
  const exdates = recurrence
    ? props
        .filter((p) => p.name === "EXDATE")
        .flatMap((p) => p.value.split(",").map((value) => key(when({ ...p, value }, zone))))
        .filter((k): k is string => k !== null)
    : [];
  return { event: { ...base, ...times, recurrence, exdates, recurrenceId }, ...(note ? { note } : {}) };
}

/* ───────────────────────────── writing ───────────────────────────── */

const escape = (v: string) => v.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** A line cut at 75 octets, never inside a character, each further part starting with a space. */
function fold(line: string): string {
  const out: string[] = [];
  let part = "";
  let bytes = 0;
  for (const ch of line) {
    const size = new TextEncoder().encode(ch).length;
    if (bytes + size > (out.length ? 74 : 75)) {
      out.push(part);
      part = "";
      bytes = 0;
    }
    part += ch;
    bytes += size;
  }
  out.push(part);
  return out.join("\r\n ");
}

const compactDate = (date: string) => date.replaceAll("-", "");
/** A wall time on a zone's clock: 20261216T093000. */
function wall(at: string, zone: string): string {
  const p = zonedParts(new Date(at), zone);
  return `${compactDate(p.date)}T${p.time.replace(":", "")}00`;
}
const utc = (at: string) => new Date(at).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function dateLine(name: string, e: Pick<IcsEvent, "allDay" | "timeZone">, value: string): string {
  if (e.allDay) return `${name};VALUE=DATE:${compactDate(value)}`;
  return e.timeZone === "UTC" ? `${name}:${utc(value)}` : `${name};TZID=${e.timeZone}:${wall(value, e.timeZone)}`;
}

/**
 * A calendar's events as an iCalendar file. A timed event's times are written on its own zone's clock, named by
 * TZID, so a weekly 9 AM stays at 9 AM across a change of clocks wherever the file is opened. One in UTC is that moment
 * to every calendar, even one that doesn't know the zone's name.
 */
export function toIcs(events: IcsEvent[], { name, now }: { name: string; now: string }): string {
  const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Spector//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${escape(name)}`];
  for (const e of events) {
    out.push("BEGIN:VEVENT", `UID:${escape(e.uid)}`, `DTSTAMP:${utc(now)}`);
    if (e.recurrenceId) out.push(dateLine("RECURRENCE-ID", e, e.recurrenceId));
    out.push(dateLine("DTSTART", e, e.allDay ? e.startDate! : e.startsAt!), dateLine("DTEND", e, e.allDay ? e.endDate! : e.endsAt!));
    if (e.recurrence) out.push(`RRULE:${e.recurrence.replace(/^RRULE:/i, "")}`);
    for (const x of e.exdates) out.push(dateLine("EXDATE", e, x));
    out.push(`SUMMARY:${escape(e.title)}`);
    if (e.location) out.push(`LOCATION:${escape(e.location)}`);
    if (e.description) out.push(`DESCRIPTION:${escape(e.description)}`);
    if (e.private) out.push("CLASS:PRIVATE");
    out.push("END:VEVENT");
  }
  out.push("END:VCALENDAR");
  return `${out.map(fold).join("\r\n")}\r\n`;
}
