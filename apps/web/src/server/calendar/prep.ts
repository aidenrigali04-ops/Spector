import "server-only";
import { eventWhen, isPrepared, zoneCity, type AiRecord, type AiRecordKind, type PreparedKind } from "@spector/core";
import { calendarPrefsOn } from "@/server/calendar/preferences";
import { asViewer, row } from "@/server/sql";
import { readEvent, type EditableEvent } from "./event";

/*
 * What a prep brief reads beside the firm's records (Calendar's AI, part 4): the event itself, as the person asking sees
 * it. One on a wall's other side, a private one of somebody else's, or one that's gone isn't there, and all of them are
 * said alike. What it's about is its matter, or its client when it has none.
 */

export interface PrepEvent {
  /** Its own row: an occurrence changed on its own has one. */
  id: string;
  kind: PreparedKind;
  title: string;
  record: AiRecord;
  /** Its matter, or its client where it has none. Null when it's filed to neither, so there's nothing to read. */
  of: { object: "client" | "matter"; id: string } | null;
  /** What it's called and says, to look through for a client's name. */
  says: string;
}

const LABELS: [keyof Pick<EditableEvent, "court" | "judge" | "courtroom" | "deponent" | "courtReporter">, string][] = [
  ["court", "Court"],
  ["judge", "Judge"],
  ["courtroom", "Courtroom"],
  ["deponent", "Deponent"],
  ["courtReporter", "Court reporter"],
];

/** Null when there's no such event for this person, or it's no kind anyone prepares for. `at`: which one, of a series. */
export async function prepEvent(id: string, at: string | null): Promise<PrepEvent | null> {
  return asViewer(async (q, viewer) => {
    const event = await readEvent(q, viewer.firm.id, viewer.id, id, at ?? undefined);
    if (!event || !isPrepared(event.kind)) return null;
    // On the firm's clock, as every record is, whichever one the person's calendar draws on. Then it's said to be.
    const timeZone = viewer.firm.timezone;
    const own = (await calendarPrefsOn(q, viewer)).timeZone;
    const { matter, client } = event;
    // With its year, which its hours are said without. An all-day one is a day, whatever the zone.
    const dated = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: event.allDay ? "UTC" : timeZone });
    // Named as its records are: "Matter 2026-0001 Bellhaven contract dispute".
    const number = matter ? (await row<{ number: string | null }>(q, "select number from public.matters where id = $1", [matter.id]))?.number : null;
    const guests = event.guests.filter((g) => g.response !== "no").map((g) => g.name);
    const line = (label: string, value: string | null | undefined) => (value?.trim() ? `${label}: ${value.replace(/\s+/g, " ").trim()}.` : null);
    const text = [
      [line("Kind", event.kind), line("When", `${eventWhen(event, timeZone)}${event.allDay || own === timeZone ? "" : ` (${zoneCity(timeZone)} time)`}`), line("Date", dated.format(new Date(event.startsAt ?? `${event.startDate}T12:00:00Z`))), line("Where", event.location), ...LABELS.map(([key, label]) => line(label, event[key])), line("Organized by", event.organizer.name), line("Invited from the firm", guests.join(", "))].filter(Boolean).join(" "),
      event.description?.trim(),
    ].filter(Boolean).join("\n");
    const name = matter ? ["Matter", number, matter.name].filter(Boolean).join(" ") : client ? `Client ${client.name}` : "The calendar";
    return {
      id: event.id,
      kind: event.kind,
      title: event.title,
      record: { kind: "event", title: event.title, of: name, href: `/calendar/event/${event.id}${event.occurrence && event.seriesId === event.id ? `?at=${encodeURIComponent(event.occurrence)}` : ""}`, text },
      of: matter ? { object: "matter", id: matter.id } : client ? { object: "client", id: client.id } : null,
      says: [event.title, event.location, ...LABELS.map(([key]) => event[key]), event.description].filter(Boolean).join("\n"),
    };
  });
}

/** What a long file is read for, by what someone prepares: a court's day turns on what's disputed, a client's on what's owed and promised. */
const COURT = "motion hearing order disputed claim defense evidence exhibit witness testimony expert disclosure amount damages offer settlement deadline filed task open";
const CLIENT = "agreement signed fee owed invoice due waiting promise update sent received offer settlement decision question deadline task open";
export const prepWords = (event: PrepEvent): string => [event.title, event.record.text, event.kind === "hearing" || event.kind === "deposition" ? COURT : CLIENT].join(" ");

const ALWAYS: readonly AiRecordKind[] = ["client", "contacts", "matter", "fact", "agreement", "offer", "event", "task", "note", "meeting", "page", "document", "waiting", "promise", "update"];
/** What the client owes is for a meeting, and no court's business. */
export const prepKinds = (kind: PreparedKind): readonly AiRecordKind[] => (kind === "hearing" || kind === "deposition" ? ALWAYS : [...ALWAYS, "invoice"]);
