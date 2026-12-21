import "server-only";
import { ICS_MAX_EVENTS, parseEventInput, parseIcs, type CalendarId, type IcsEvent } from "@spector/core";
import type { Queryable } from "@spector/db";
import { EVENT_COLUMNS, eventValues, findOccurrence, insertException } from "@/server/calendar/series-edit";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * M2 Calendar, slice 5d: a calendar file (.ics) in and out. Importing puts a file's events on the person's own
 * calendar as meetings they organize, with no guests, so nobody is invited or told; a series keeps its deleted dates
 * and its changed occurrences. Each event goes through the event form's own checks, and one that fails them is named
 * and left out rather than failing the rest. Exporting gives a calendar's events back as a file.
 */

export type ImportResult =
  | { ok: true; imported: number; already: number; notes: string[] }
  | { ok: false; message: string; field?: "file" | "matterId" };

/** What a refusal from the event form's checks says in a note: "Board call: keep the title to 300 characters". */
function leftOut(title: string, message: string): string {
  return `${title || "An event"}: ${message.charAt(0).toLowerCase()}${message.slice(1)}, so not imported.`;
}

/** The event form's fields for one event of the file. */
function asInput(e: IcsEvent, matterId: string | null) {
  return {
    kind: "meeting",
    title: e.title.slice(0, 300),
    allDay: e.allDay,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    startDate: e.startDate,
    endDate: e.endDate,
    timeZone: e.timeZone,
    location: e.location,
    description: e.description,
    matterId,
    visibility: e.private ? "private" : "default",
    recurrence: e.recurrence,
  };
}

/** A UID the database keeps: a key that long is cut to fit (two that share their first 255 characters are one). */
const uidOf = (uid: string) => uid.slice(0, 255) || null;

/**
 * Imports a file's events onto the viewer's calendar, or a matter's when one is named. An event whose UID is already
 * on their calendar (outside the trash) is left as it is and counted as already there; a changed occurrence whose
 * series isn't in the file comes in as an event of its own.
 */
export async function importCalendarFile(q: Queryable, viewer: Viewer, text: string, matterId: string | null, zone: string): Promise<ImportResult> {
  const read = parseIcs(text, zone);
  if (read.events.length === 0) return { ok: false, field: "file", message: read.notes[0] ?? "There are no events in this file." };
  if (matterId && !(await row(q, "select id from public.matters where id = $1 and workspace_id = $2", [matterId, viewer.firm.id]))) {
    return { ok: false, field: "matterId", message: "That matter can't be found." };
  }

  const notes = [...read.notes];
  const series = read.events.filter((e) => !e.recurrenceId);
  const changes = read.events.filter((e) => e.recurrenceId);
  const uids = [...new Set(read.events.map((e) => uidOf(e.uid)).filter((u): u is string => u !== null))];
  const there = new Set(
    (
      await rows<{ uid: string }>(
        q,
        `select ics_uid as uid from public.events
         where workspace_id = $1 and organizer_id = $2 and ics_uid = any($3::text[]) and series_id is null and deleted_at is null`,
        [viewer.firm.id, viewer.id, uids],
      )
    ).map((r) => r.uid),
  );

  let imported = 0;
  let already = 0;
  const made = new Map<string, string>();
  const insert = async (e: IcsEvent, uid: string | null): Promise<string | null | "already"> => {
    const parsed = parseEventInput(asInput(e, matterId));
    if (!parsed.ok) {
      notes.push(leftOut(e.title, parsed.message));
      return null;
    }
    // Another import of the same file in the same moment may have got there first: then it's already there.
    const r = await row<{ id: string }>(
      q,
      `insert into public.events (workspace_id, ics_uid, ${EVENT_COLUMNS.join(", ")})
       values ($1, $2, ${EVENT_COLUMNS.map((_, i) => `$${i + 3}`).join(", ")})
       on conflict (workspace_id, organizer_id, ics_uid) where ics_uid is not null and series_id is null and deleted_at is null do nothing
       returning id`,
      [viewer.firm.id, uid, ...eventValues(parsed.value)],
    );
    return r?.id ?? "already";
  };

  for (const e of series) {
    const uid = uidOf(e.uid);
    if (uid && (there.has(uid) || made.has(uid))) {
      already += 1;
      continue;
    }
    const id = await insert(e, uid);
    if (id === "already") already += 1;
    if (!id || id === "already") continue;
    imported += 1;
    if (uid) made.set(uid, id);
    if (!e.recurrence) continue;
    // Its deleted dates, as occurrences deleted on their own. A date that isn't one of its occurrences is ignored.
    for (const key of e.exdates) {
      const t = await findOccurrence(q, viewer.firm.id, id, key);
      if (!t || t === "single" || t.exception) continue;
      const gone = await insertException(q, viewer.firm.id, t, t.original);
      await q.query("update public.events set deleted_at = now() where id = $1 and workspace_id = $2", [gone, viewer.firm.id]);
    }
  }

  for (const e of changes) {
    const uid = uidOf(e.uid);
    const seriesId = uid ? made.get(uid) : undefined;
    if (!seriesId) {
      // Its series was already here (this is the same file again), or isn't in the file at all.
      if (uid && there.has(uid)) continue;
      const own = await insert({ ...e, recurrence: null, recurrenceId: null }, null);
      if (own && own !== "already") imported += 1;
      continue;
    }
    const t = await findOccurrence(q, viewer.firm.id, seriesId, e.recurrenceId!);
    if (!t || t === "single" || t.exception) {
      notes.push(`${e.title || "An event"}: a change to a date its series doesn't have, so not imported.`);
      continue;
    }
    const parsed = parseEventInput(asInput({ ...e, recurrence: null }, matterId));
    if (!parsed.ok) {
      notes.push(leftOut(e.title, parsed.message));
      continue;
    }
    const v = parsed.value;
    const changed = await insertException(q, viewer.firm.id, t, { startsAt: v.startsAt, endsAt: v.endsAt, startDate: v.startDate, endDate: v.endDate });
    await q.query("update public.events set title = $3, location = $4, description = $5 where id = $1 and workspace_id = $2", [
      changed,
      viewer.firm.id,
      v.title,
      v.location,
      v.description,
    ]);
  }

  return { ok: true, imported, already, notes };
}

type ExportRow = {
  id: string;
  uid: string | null;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  recurrence: string | null;
  visibility: string;
  seriesId: string | null;
  occurrence: string | null;
  deleted: boolean;
};

/** The calendars a file can be made of: the person's own, Deadlines, and a matter's. */
export function exportable(calendar: CalendarId): boolean {
  return calendar === "me" || calendar === "deadlines" || calendar.startsWith("matter:");
}

/**
 * A calendar's events for a file, as the week shows them on that calendar, at any date: the person's own (what they
 * organize or haven't declined), the deadlines they answer for or whose matter team they're on, or a matter's. Its
 * newest 2,000 events and series come, each series with its deleted dates and its changed occurrences. Null when the
 * calendar can't be exported or the matter can't be read.
 */
export async function exportCalendar(q: Queryable, viewer: Viewer, calendar: CalendarId): Promise<{ name: string; events: IcsEvent[] } | null> {
  if (!exportable(calendar)) return null;
  const matterId = calendar.startsWith("matter:") ? calendar.slice(7) : null;
  let name = calendar === "deadlines" ? "Deadlines" : "Spector";
  if (matterId) {
    const m = await row<{ name: string }>(q, "select name from public.matters where id = $1 and workspace_id = $2", [matterId, viewer.firm.id]);
    if (!m) return null;
    name = m.name;
  } else if (calendar === "me") {
    const me = await row<{ name: string | null }>(q, "select full_name as name from public.profiles where id = $1", [viewer.id]);
    name = me?.name ?? "My calendar";
  }
  const which =
    calendar === "me"
      ? `(e.kind <> 'deadline' and (e.organizer_id = $2
           or exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = $2 and g.response <> 'no')))`
      : calendar === "deadlines"
        ? `(e.kind = 'deadline' and (e.organizer_id = $2 or e.responsible_id = $2 or e.backup_id = $2
             or exists (select 1 from public.matter_team t where t.matter_id = e.matter_id and t.user_id = $2)))`
        : "e.matter_id = $3::uuid";
  const COLUMNS = `e.id, e.ics_uid as uid, e.title, e.description, e.location, e.all_day as "allDay",
    to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "startsAt",
    to_char(e.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "endsAt",
    e.start_date as "startDate", e.end_date as "endDate", e.time_zone as "timeZone", e.recurrence, e.visibility,
    e.series_id as "seriesId", e.occurrence, e.deleted_at is not null as deleted`;
  const tops = await rows<ExportRow>(
    q,
    `select ${COLUMNS} from public.events e
     where e.workspace_id = $1 and e.deleted_at is null and e.series_id is null and ${which}
     order by coalesce(e.starts_at, e.start_date::timestamptz) desc, e.id
     limit ${ICS_MAX_EVENTS}`,
    [viewer.firm.id, viewer.id, matterId],
  );
  const seriesIds = tops.filter((e) => e.recurrence).map((e) => e.id);
  const exceptions = seriesIds.length
    ? await rows<ExportRow>(q, `select ${COLUMNS} from public.events e where e.series_id = any($1::uuid[]) order by e.occurrence`, [seriesIds])
    : [];
  const uid = (e: ExportRow) => e.uid ?? `${e.id}@spector`;
  const asIcs = (e: ExportRow, over: Partial<IcsEvent> = {}): IcsEvent => ({
    uid: uid(e),
    title: e.title,
    description: e.description,
    location: e.location,
    allDay: e.allDay,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    startDate: e.startDate,
    endDate: e.endDate,
    timeZone: e.timeZone,
    recurrence: e.recurrence,
    exdates: [],
    recurrenceId: null,
    private: e.visibility === "private",
    ...over,
  });
  const events: IcsEvent[] = [];
  for (const e of [...tops].reverse()) {
    const own = exceptions.filter((x) => x.seriesId === e.id);
    events.push(asIcs(e, { exdates: own.filter((x) => x.deleted).map((x) => x.occurrence!) }));
    for (const x of own.filter((x) => !x.deleted)) events.push(asIcs(x, { uid: uid(e), recurrence: null, recurrenceId: x.occurrence }));
  }
  return { name, events };
}
