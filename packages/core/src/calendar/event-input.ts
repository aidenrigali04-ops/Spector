/*
 * What the event form sends (M2, Slice 2), checked the way the database checks it (20261224000500_calendar):
 * the same kinds, limits and https-only video links, so a refusal names its field before anything is saved.
 */
import { zonedParts } from "../crm/time";
import { parseRule, ruleText } from "./recurrence";

export const EVENT_KINDS = ["meeting", "hearing", "deposition", "deadline", "consultation", "out_of_office"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const EVENT_VISIBILITIES = ["default", "private"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export interface EventInput {
  kind: EventKind;
  title: string;
  allDay: boolean;
  /** A timed event's moments. */
  startsAt: string | null;
  endsAt: string | null;
  /** An all-day event's first day and the day after its last. */
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  location: string | null;
  videoUrl: string | null;
  clientId: string | null;
  matterId: string | null;
  visibility: EventVisibility;
  description: string | null;
  /** A hearing's. */
  court: string | null;
  judge: string | null;
  courtroom: string | null;
  /** A deposition's. */
  deponent: string | null;
  courtReporter: string | null;
  /** A deadline's (Slice 3). No responsible attorney means the person saving it. */
  responsibleId: string | null;
  backupId: string | null;
  rule: string | null;
  triggerEvent: string | null;
  triggerDate: string | null;
  /** Calendar days from the trigger: negative counts back. */
  countDays: number | null;
  /** Slice 7a: a critical deadline waits for a second attorney's check. A counted one always is. */
  critical: boolean;
  jurisdiction: string | null;
  /** Where the trigger came from: "Proof of service, Dkt. 4". */
  triggerSource: string | null;
  /** Firm members invited (Slice 4a), once each; none on a deadline or out of office. */
  guestIds: string[];
  /** Out of office only: whether it declines new invitations, and with what message. */
  declineInvites: boolean | null;
  declineNote: string | null;
  /** How it repeats (Slice 4b), as RRULE text in its one written form; null when it doesn't. Deadlines and out of office don't. */
  recurrence: string | null;
}

export type EventInputField = keyof EventInput | "when";
export type ParsedEventInput = { ok: true; value: EventInput } | { ok: false; field: EventInputField; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The longest each text may be, as the table's checks have it. */
const LIMITS = {
  title: 300,
  location: 500,
  videoUrl: 2000,
  description: 10_000,
  court: 200,
  judge: 200,
  courtroom: 100,
  deponent: 200,
  courtReporter: 200,
  rule: 500,
  triggerEvent: 200,
  triggerSource: 300,
  jurisdiction: 200,
  declineNote: 300,
} as const;

const LABELS: Record<keyof typeof LIMITS, string> = {
  title: "the title",
  location: "the location",
  videoUrl: "the video link",
  description: "the notes",
  court: "the court",
  judge: "the judge",
  courtroom: "the courtroom",
  deponent: "the deponent",
  courtReporter: "the court reporter",
  rule: "the rule",
  triggerEvent: "what it counts from",
  triggerSource: "where the trigger came from",
  jurisdiction: "the jurisdiction",
  declineNote: "the message",
};

class Refused extends Error {
  constructor(
    readonly field: EventInputField,
    message: string,
  ) {
    super(message);
  }
}

function text(raw: Record<string, unknown>, field: keyof typeof LIMITS): string | null {
  const value = raw[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Refused(field, `Check ${LABELS[field]}`);
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed.length > LIMITS[field]) throw new Refused(field, `Keep ${LABELS[field]} to ${LIMITS[field].toLocaleString("en-US")} characters`);
  return trimmed;
}

const ID_REFUSALS = {
  clientId: "Choose a client",
  matterId: "Choose a matter",
  responsibleId: "Choose who's responsible",
  backupId: "Choose a backup",
} as const;

function id(raw: Record<string, unknown>, field: keyof typeof ID_REFUSALS): string | null {
  const value = raw[field];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !UUID.test(value)) throw new Refused(field, ID_REFUSALS[field]);
  return value;
}

const UUID_LIST_MAX = 50;

/** The firm members invited, once each; none for a kind that takes no guests. */
function guests(r: Record<string, unknown>, kind: EventKind): string[] {
  const raw = r.guestIds ?? [];
  if (!Array.isArray(raw) || raw.some((g) => typeof g !== "string" || !UUID.test(g))) throw new Refused("guestIds", "Choose guests from the firm");
  if (kind === "deadline" || kind === "out_of_office") return [];
  const ids = raw.map((g: string) => g.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new Refused("guestIds", "Each guest once");
  if (ids.length > UUID_LIST_MAX) throw new Refused("guestIds", `Up to ${UUID_LIST_MAX} guests`);
  return ids;
}

/** The rule, checked against the menu's subset and against the event's start day on its own clock. */
function repeating(r: Record<string, unknown>, kind: EventKind, startDay: string): string | null {
  if (kind === "deadline" || kind === "out_of_office") return null;
  if (r.recurrence === undefined || r.recurrence === null || r.recurrence === "") return null;
  const rule = typeof r.recurrence === "string" ? parseRule(r.recurrence) : null;
  if (!rule) throw new Refused("recurrence", "Choose how it repeats");
  if ("until" in rule.ends && rule.ends.until < startDay) throw new Refused("recurrence", "Ends before it starts");
  return ruleText(rule);
}

/** Out of office declines new invitations unless turned off; another kind has neither. */
function declining(r: Record<string, unknown>, kind: EventKind): { declineInvites: boolean | null; declineNote: string | null } {
  if (kind !== "out_of_office") return { declineInvites: null, declineNote: null };
  return { declineInvites: r.declineInvites !== false, declineNote: text(r, "declineNote") };
}

/** A deadline's people, rule and trigger, checked the way the table checks them; null for every other kind. */
/** Why a deadline that names someone besides its organizer can't be private. */
export const PRIVATE_DEADLINE = "A deadline that names someone else can't be private";

function deadlineFields(r: Record<string, unknown>, kind: EventKind) {
  if (kind !== "deadline") {
    return { responsibleId: null, backupId: null, rule: null, triggerEvent: null, triggerDate: null, countDays: null, critical: false, jurisdiction: null, triggerSource: null };
  }
  const responsibleId = id(r, "responsibleId");
  const backupId = id(r, "backupId");
  if (backupId && backupId === responsibleId) throw new Refused("backupId", "Choose a different backup");
  const rule = text(r, "rule");
  const triggerEvent = text(r, "triggerEvent");
  const rawDate = r.triggerDate === "" ? null : (r.triggerDate ?? null);
  const triggerDate = rawDate === null ? null : day(rawDate);
  if (rawDate !== null && triggerDate === null) throw new Refused("triggerDate", "Choose the trigger date");
  const rawCount = r.countDays === "" ? null : (r.countDays ?? null);
  if (rawCount !== null && (typeof rawCount !== "number" || !Number.isInteger(rawCount) || rawCount === 0 || Math.abs(rawCount) > 999)) {
    throw new Refused("countDays", "Count whole days, up to 999");
  }
  if (triggerDate && !triggerEvent) throw new Refused("triggerEvent", "Name what it counts from");
  if ((triggerEvent || rawCount !== null) && !triggerDate) throw new Refused("triggerDate", "Choose the trigger date");
  const triggerSource = text(r, "triggerSource");
  if (triggerSource && !triggerEvent) throw new Refused("triggerEvent", "Name what it counts from");
  const jurisdiction = text(r, "jurisdiction");
  // Counted from a trigger, it's critical whatever the box says.
  const critical = rawCount !== null || r.critical === true;
  return { responsibleId, backupId, rule, triggerEvent, triggerDate, countDays: rawCount as number | null, critical, jurisdiction, triggerSource };
}

function realZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || zone === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const moment = (value: unknown): number | null => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? Date.parse(value) : null);
const day = (value: unknown): string | null =>
  typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : null;

/** The event form's fields, checked, trimmed and cleared of another kind's details. */
export function parseEventInput(raw: unknown): ParsedEventInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, field: "title", message: "Add a title" };
  const r = raw as Record<string, unknown>;
  try {
    if (!EVENT_KINDS.includes(r.kind as EventKind)) throw new Refused("kind", "Choose a kind");
    const kind = r.kind as EventKind;
    const title = text(r, "title");
    if (!title) throw new Refused("title", "Add a title");
    const visibility = r.visibility === undefined || r.visibility === null ? "default" : r.visibility;
    if (!EVENT_VISIBILITIES.includes(visibility as EventVisibility)) throw new Refused("visibility", "Choose who sees it");
    if (!realZone(r.timeZone)) throw new Refused("timeZone", "Choose a time zone");

    const allDay = r.allDay === true;
    let when: Pick<EventInput, "startsAt" | "endsAt" | "startDate" | "endDate">;
    if (allDay) {
      const startDate = day(r.startDate);
      const endDate = day(r.endDate);
      if (!startDate || !endDate) throw new Refused("when", "Choose the dates");
      if (endDate <= startDate) throw new Refused("when", "Ends before it starts");
      when = { startsAt: null, endsAt: null, startDate, endDate };
    } else {
      const starts = moment(r.startsAt);
      const ends = moment(r.endsAt);
      if (starts === null || ends === null) throw new Refused("when", "Choose the times");
      if (ends <= starts) throw new Refused("when", "Ends before it starts");
      when = { startsAt: new Date(starts).toISOString(), endsAt: new Date(ends).toISOString(), startDate: null, endDate: null };
    }

    const videoUrl = text(r, "videoUrl");
    if (videoUrl && !/^https:\/\/\S+$/.test(videoUrl)) throw new Refused("videoUrl", "Use an https link");

    const court = text(r, "court");
    const judge = text(r, "judge");
    const courtroom = text(r, "courtroom");
    const deponent = text(r, "deponent");
    const courtReporter = text(r, "courtReporter");
    const hearing = kind === "hearing";
    const deposition = kind === "deposition";
    const deadline = deadlineFields(r, kind);
    // A private event is its organizer's alone; the database also refuses a responsible attorney who isn't them.
    if (visibility === "private" && deadline.backupId) throw new Refused("visibility", PRIVATE_DEADLINE);

    return {
      ok: true,
      value: {
        kind,
        title,
        allDay,
        ...when,
        timeZone: r.timeZone as string,
        location: text(r, "location"),
        videoUrl,
        clientId: id(r, "clientId"),
        matterId: id(r, "matterId"),
        visibility: visibility as EventVisibility,
        description: text(r, "description"),
        court: hearing ? court : null,
        judge: hearing ? judge : null,
        courtroom: hearing ? courtroom : null,
        deponent: deposition ? deponent : null,
        courtReporter: deposition ? courtReporter : null,
        ...deadline,
        guestIds: guests(r, kind),
        ...declining(r, kind),
        recurrence: repeating(r, kind, when.startDate ?? zonedParts(new Date(when.startsAt!), r.timeZone as string).date),
      },
    };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, field: err.field, message: err.message };
    throw err;
  }
}
