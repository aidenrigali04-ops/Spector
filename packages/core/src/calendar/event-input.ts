/*
 * What the event form sends (M2, Slice 2), checked the way the database checks it (20261224000500_calendar):
 * the same kinds, limits and https-only video links, so a refusal names its field before anything is saved.
 */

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

function id(raw: Record<string, unknown>, field: "clientId" | "matterId"): string | null {
  const value = raw[field];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !UUID.test(value)) throw new Refused(field, field === "clientId" ? "Choose a client" : "Choose a matter");
  return value;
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
      },
    };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, field: err.field, message: err.message };
    throw err;
  }
}
