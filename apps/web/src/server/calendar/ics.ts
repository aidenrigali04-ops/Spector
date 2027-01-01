import "server-only";
import { eventWhen, ICS_MAX_EVENTS, icsExportable, occurrenceAt, parseEventInput, parseIcs, triggerMoves, zonedParts, type CalendarId, type Clock, type IcsEvent, type OnTrigger, type TriggerMove } from "@spector/core";
import type { Queryable } from "@spector/db";
import { seriesOf } from "@/server/calendar/series";
import { EVENT_COLUMNS, eventValues, findOccurrence, insertException, LITE, type EventLite, type MoveTo } from "@/server/calendar/series-edit";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * M2 Calendar, slice 5d: a calendar file (.ics) in and out. Importing puts a file's events on the person's own
 * calendar as meetings they organize, with no guests, so nobody is invited or told; a series keeps its deleted dates
 * and its changed occurrences. Each event goes through the event form's own checks, and one that fails them is named
 * and left out rather than failing the rest. Exporting gives a calendar's events back as a file.
 */

/** A deadline on the event's matter that counts from the day it was on: where it would go with it. */
export interface ImportDeadline extends TriggerMove {
  /** What it counts from, as it was named. */
  trigger: string;
  canMove: boolean;
  /** Whom to ask, when the person can't move it. */
  who: string | null;
}

/** Taking the file's time for one event (or one date of a series): what it's moved from and to. */
export interface ImportMove {
  id: string;
  at?: string;
  from: MoveTo;
  to: MoveTo;
}

/**
 * An event already on the calendar that the file has otherwise: when it is here, and in the file (null: taken off
 * there). `move` is null where it's changed on the calendar instead: a whole series, a date taken off, all day or not.
 */
export interface ImportDifference {
  title: string;
  here: string;
  file: string | null;
  move: ImportMove | null;
  deadlines: ImportDeadline[];
}

export type ImportResult =
  | { ok: true; imported: number; already: number; notes: string[]; differs: ImportDifference[] }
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

type Times = Pick<EventLite, "allDay" | "startsAt" | "endsAt" | "startDate" | "endDate">;
const instant = (iso: string | null) => (iso ? Date.parse(iso) : null);
const sameTimes = (a: Times, b: Times) =>
  a.allDay === b.allDay &&
  (a.allDay ? a.startDate === b.startDate && a.endDate === b.endDate : instant(a.startsAt) === instant(b.startsAt) && instant(a.endsAt) === instant(b.endsAt));

/** When both are, as the event's card says it, each with its year when the years differ. */
function bothTimes(here: Times, file: Times, zone: string, clock: Clock): Pick<ImportDifference, "here" | "file"> {
  const year = (t: Times) => (t.allDay ? t.startDate!.slice(0, 4) : new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric" }).format(new Date(t.startsAt!)));
  const years = year(here) !== year(file);
  const say = (t: Times) => `${eventWhen(t, zone, clock)}${years ? ` (${year(t)})` : ""}`;
  return { here: say(here), file: say(file) };
}

const moveOf = (t: Times): MoveTo => (t.allDay ? { startDate: t.startDate!, endDate: t.endDate! } : { startsAt: new Date(t.startsAt!).toISOString(), endsAt: new Date(t.endsAt!).toISOString() });
const dayOf = (t: Times, zone: string) => (t.allDay ? t.startDate! : zonedParts(new Date(t.startsAt!), zone).date);

/** The open deadlines on these matters that count from these days, whatever each calls what it counts from. */
async function countedFrom(q: Queryable, firmId: string, on: { matterId: string; day: string }[]) {
  if (on.length === 0) return [];
  return rows<OnTrigger & { matterId: string; day: string; trigger: string; canMove: boolean; who: string }>(
    q,
    `select e.id, e.title, e.matter_id as "matterId", e.trigger_event as trigger, to_char(e.trigger_date, 'YYYY-MM-DD') as day,
            to_char(coalesce(e.start_date, (e.starts_at at time zone w.timezone)::date), 'YYYY-MM-DD') as date, e.count_days as "countDays",
            coalesce(e.organizer_id = auth.uid() or auth.uid() in (e.responsible_id, e.backup_id), false) as "canMove",
            coalesce(nullif(p.display_name, ''), p.email, 'its responsible attorney') as who
     from public.events e
     join public.workspaces w on w.id = e.workspace_id
     left join public.profiles p on p.id = e.responsible_id
     where e.workspace_id = $1 and e.kind = 'deadline' and e.deleted_at is null and e.done_at is null
       and (e.matter_id, e.trigger_date) in (select * from unnest($2::uuid[], $3::date[]))
     order by date, e.title, e.id limit 200`,
    [firmId, on.map((o) => o.matterId), on.map((o) => o.day)],
  );
}

/** A UID the database keeps: a key that long is cut to fit (two that share their first 255 characters are one). */
const uidOf = (uid: string) => uid.slice(0, 255) || null;
/** One date of a series that comes without its series is an event of its own: its key is the series' with the date. */
const uidAlone = (e: IcsEvent) => (e.uid ? `${e.uid.slice(0, 220)} ${e.recurrenceId}` : null);

/**
 * Imports a file's events onto the viewer's calendar, or a matter's when one is named. An event whose UID is already
 * on their calendar (outside the trash) is left as it is and counted as already there, and given back with both times when
 * the file has it at another one (a hearing that moved since), for the person to accept (`acceptImportedMoves`); a
 * changed occurrence whose series isn't in the file comes in as an event of its own.
 */
export async function importCalendarFile(q: Queryable, viewer: Viewer, text: string, matterId: string | null, zone: string, clock: Clock = "12"): Promise<ImportResult> {
  const read = parseIcs(text, zone);
  if (read.events.length === 0) return { ok: false, field: "file", message: read.notes[0] ?? "There are no events in this file." };
  if (matterId && !(await row(q, "select id from public.matters where id = $1 and workspace_id = $2 and deleted_at is null", [matterId, viewer.firm.id]))) {
    return { ok: false, field: "matterId", message: "That matter can't be found." };
  }

  const notes = [...read.notes];
  const series = read.events.filter((e) => !e.recurrenceId);
  const changes = read.events.filter((e) => e.recurrenceId);
  const uids = [...new Set([...read.events.map((e) => uidOf(e.uid)), ...changes.map(uidAlone)].filter((u): u is string => u !== null))];
  const there = new Map(
    (
      await rows<EventLite & { uid: string; matterId: string | null }>(
        q,
        `select e.ics_uid as uid, e.matter_id as "matterId", ${LITE} from public.events e
         where e.workspace_id = $1 and e.organizer_id = $2 and e.ics_uid = any($3::text[]) and e.series_id is null and e.deleted_at is null`,
        [viewer.firm.id, viewer.id, uids],
      )
    ).map((r) => [r.uid, r]),
  );
  const repeating = [...there.values()].filter((e) => e.recurrence).map((e) => e.id);
  const alone = new Map(
    (repeating.length
      ? await rows<EventLite & { deleted: boolean }>(q, `select ${LITE}, e.deleted_at is not null as deleted from public.events e where e.series_id = any($1::uuid[])`, [repeating])
      : []
    ).map((e) => [`${e.seriesId} ${e.occurrence}`, e]),
  );
  const differs: (Omit<ImportDifference, "deadlines"> & { on: { matterId: string; day: string; to: string } | null })[] = [];
  /** A time the person can take from the file: one event's, or one date's of a series. */
  const offer = (title: string, here: EventLite & { matterId: string | null }, was: Times, now: Times, at?: string) => {
    const same = was.allDay === now.allDay;
    const [day, to] = [dayOf(was, here.timeZone), dayOf(now, here.timeZone)];
    differs.push({
      title,
      ...bothTimes(was, now, zone, clock),
      move: same ? { id: here.id, ...(at === undefined ? {} : { at }), from: moveOf(was), to: moveOf(now) } : null,
      on: same && here.matterId && day !== to ? { matterId: here.matterId, day, to } : null,
    });
  };
  /** A date of a series that's here, as it is now: null when it isn't one, or was deleted here. */
  const dateOf = (e: EventLite, key: string): Times | null => {
    const own = alone.get(`${e.id} ${key}`);
    if (own) return own.deleted ? null : own;
    const s = seriesOf(e);
    const at = s && occurrenceAt(s, key);
    return at ? { ...at, allDay: e.allDay } : null;
  };
  /** Names what the file has otherwise about an event that's here. */
  const compare = (e: IcsEvent, here: EventLite & { matterId: string | null }) => {
    const parsed = parseEventInput(asInput(e, matterId));
    if (!parsed.ok) return;
    const v = parsed.value;
    if (!sameTimes(here, v)) {
      if (here.recurrence || v.recurrence) differs.push({ title: v.title, ...bothTimes(here, v, zone, clock), move: null, on: null });
      else offer(v.title, here, here, v);
    } else if ((here.recurrence ?? null) !== (v.recurrence ?? null)) {
      const when = eventWhen(here, zone, clock);
      differs.push({ title: v.title, here: when, file: v.recurrence ? "The same start, on other dates after it" : "Only that date", move: null, on: null });
    }
    if (here.recurrence)
      for (const key of e.exdates) {
        const at = dateOf(here, key);
        if (at) differs.push({ title: v.title, here: eventWhen(at, zone, clock), file: null, move: null, on: null });
      }
  };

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
      const here = uid && there.get(uid);
      if (here) compare(e, here);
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
      const here = uid && there.get(uid);
      if (here) {
        const at = here.recurrence ? dateOf(here, e.recurrenceId!) : null;
        const v = parseEventInput(asInput({ ...e, recurrence: null }, matterId));
        if (at && v.ok && !sameTimes(at, v.value)) offer(v.value.title, here, at, v.value, e.recurrenceId!);
        continue;
      }
      const alone = { ...e, recurrence: null, recurrenceId: null, exdates: [] };
      const mine = there.get(uidAlone(e) ?? "");
      const own = mine ? "already" : await insert(alone, uidAlone(e));
      if (mine) compare(alone, mine);
      if (own === "already") already += 1;
      else if (own) imported += 1;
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

  const counted = await countedFrom(q, viewer.firm.id, differs.flatMap((d) => (d.on ? [d.on] : [])));
  return {
    ok: true,
    imported,
    already,
    notes,
    differs: differs.map(({ on, ...d }) => {
      const its = on ? counted.filter((c) => c.matterId === on.matterId && c.day === on.day) : [];
      const goes = on ? triggerMoves(its, on.day, on.to) : [];
      return { ...d, deadlines: goes.map((m, i) => ({ ...m, trigger: its[i]!.trigger, canMove: its[i]!.canMove, who: its[i]!.canMove ? null : its[i]!.who })) };
    }),
  };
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

/**
 * A calendar's events for a file, as the week shows them on that calendar, at any date: the person's own (what they
 * organize or haven't declined), the deadlines they answer for or whose matter team they're on, or a matter's. Its
 * newest 2,000 events and series come, each series with its deleted dates and its changed occurrences. Null when the
 * calendar can't be exported or the matter can't be read.
 */
export async function exportCalendar(q: Queryable, viewer: Viewer, calendar: CalendarId): Promise<{ name: string; events: IcsEvent[] } | null> {
  if (!icsExportable(calendar)) return null;
  const matterId = calendar.startsWith("matter:") ? calendar.slice(7) : null;
  let name = calendar === "deadlines" ? "Deadlines" : "Spector";
  if (matterId) {
    const m = await row<{ name: string }>(q, "select name from public.matters where id = $1 and workspace_id = $2 and deleted_at is null", [matterId, viewer.firm.id]);
    if (!m) return null;
    name = m.name;
  } else if (calendar === "me") {
    const me = await row<{ name: string | null }>(q, "select coalesce(nullif(display_name, ''), email) as name from public.profiles where id = $1", [viewer.id]);
    name = me?.name ?? "My calendar";
  }
  const which =
    calendar === "me"
      ? `(e.kind <> 'deadline' and (e.organizer_id = $2
           or exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = $2 and g.response <> 'no')))`
      : calendar === "deadlines"
        ? `(e.kind = 'deadline' and (e.organizer_id = $2 or e.responsible_id = $2 or e.backup_id = $2
             or exists (select 1 from public.matter_team t where t.matter_id = e.matter_id and t.user_id = $2)))`
        : "e.matter_id is not null";
  const COLUMNS = `e.id, e.ics_uid as uid, e.title, e.description, e.location, e.all_day as "allDay",
    to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "startsAt",
    to_char(e.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "endsAt",
    e.start_date as "startDate", e.end_date as "endDate", e.time_zone as "timeZone", e.recurrence, e.visibility,
    e.series_id as "seriesId", e.occurrence, e.deleted_at is not null as deleted`;
  const tops = await rows<ExportRow>(
    q,
    `select ${COLUMNS} from public.events e
     where e.workspace_id = $1 and e.deleted_at is null and e.series_id is null and ${which} and $2::uuid is not null
       and ($3::uuid is null or e.matter_id = $3::uuid)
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
