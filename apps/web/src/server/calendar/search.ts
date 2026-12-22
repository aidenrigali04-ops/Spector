import "server-only";
import {
  describeRepeat,
  isSearching,
  nearestOccurrence,
  NO_SEARCH,
  rangeFor,
  searchWords,
  zonedParts,
  type Clock,
  type EventKind,
  type EventSearch,
} from "@spector/core";
import type { Viewer } from "@/server/viewer";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { asViewer, rows } from "@/server/sql";
import { calendarPrefsOn } from "./preferences";
import { exceptionKeys, seriesOf } from "./series";
import type { Named } from "./week";

/*
 * Searching the calendar (M2, Slice 5b), as the signed-in person: row-level security decides which events there are
 * to find, so a walled matter's event or someone's private one is never a result, not even as Busy. It looks on every
 * calendar, shown or not. A repeating event is one result, at its next time, or its last once it's over.
 */

export interface FoundEvent {
  /** The event's id; a repeating event's, its series'. */
  id: string;
  kind: EventKind;
  title: string;
  allDay: boolean;
  /** ISO instants for a timed event; null for an all-day one. */
  startsAt: string | null;
  endsAt: string | null;
  /** YYYY-MM-DD for an all-day event, the end exclusive; null for a timed one. */
  startDate: string | null;
  endDate: string | null;
  location: string | null;
  client: Named | null;
  matter: Named | null;
  organizer: Named;
  seriesId: string | null;
  /** Its key in the series: the occurrence's original start. */
  occurrence: string | null;
  /** "Weekly on Tuesday", for a repeating event. */
  repeats: string | null;
  /** A deadline marked done. */
  done: boolean;
  private: boolean;
  /** An open critical deadline not yet confirmed (Slice 7a); null otherwise. */
  review: "pending" | "disagree" | null;
}

export interface FoundEvents {
  /** What isn't over, soonest first. */
  upcoming: FoundEvent[];
  /** What is, latest first. */
  past: FoundEvent[];
  /** Whether there are more of each than it lists. */
  more: { upcoming: boolean; past: boolean };
}

const MOST = 50;
/** The most repeating events a search reads, each worked out to its next time. */
const MOST_SERIES = 500;

type Row = Omit<FoundEvent, "organizer" | "repeats"> & {
  list: "next" | "last" | "series";
  organizerId: string;
  organizerName: string;
  timeZone: string;
  recurrence: string | null;
};

const like = (word: string) => `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const iso = (at: string | null) => (at === null ? null : new Date(at).toISOString());

/** Everything a word is looked for in. */
const SAID = `concat_ws(' | ', e.title, replace(e.kind::text, '_', ' '), e.description, e.location, e.court, e.judge, e.courtroom,
  e.deponent, e.court_reporter, e.rule, e.trigger_event, m.name, m.number, c.name, o.display_name, o.email,
  r.display_name, r.email, b.display_name, b.email, i.names)`;

/**
 * That text folded as the words are. private.fold maps every accented Latin letter, which is slow on a long
 * description, so text with none (as many bytes as characters) is only lower-cased: the same result.
 */
const FOLDED = "case when octet_length(plain.text) = length(plain.text) then lower(plain.text) else private.fold(plain.text) end";

const NOTHING: FoundEvents = { upcoming: [], past: [], more: { upcoming: false, past: false } };

export async function searchEvents(search: EventSearch): Promise<FoundEvents> {
  return asViewer(async (q, viewer) => {
    if (!isSearching(search)) return NOTHING;
    const { timeZone } = await calendarPrefsOn(q, viewer);
    return readEvents(q, viewer, search, null, timeZone);
  });
}

/** A client's or a matter's: the client's own events and those of each of its matters, or the matter's. */
export interface RecordTarget {
  object: "client" | "matter";
  id: string;
}

export interface RecordEvents extends FoundEvents {
  viewerId: string;
  /** The person's today, and the zone and clock their days and times are drawn on. */
  today: string;
  timeZone: string;
  clock: Clock;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Every event on a client's or a matter's record (M2, Slice 5d's records part), as the signed-in person reads them:
 * row-level security keeps out a walled matter's and someone's private ones, as in search. What's coming up first,
 * soonest first; then what's over, latest first.
 */
export async function recordEvents(object: RecordTarget["object"], id: string): Promise<RecordEvents> {
  return asViewer(async (q, viewer) => {
    const { timeZone, clock } = await calendarPrefsOn(q, viewer);
    const today = zonedParts(new Date(), timeZone).date;
    const found = UUID.test(id) ? await readEvents(q, viewer, NO_SEARCH, { object, id }, timeZone) : NOTHING;
    return { ...found, viewerId: viewer.id, today, timeZone, clock };
  });
}

/** A record page's events: null, logged, when they can't be read, so the rest of the record still opens. */
export async function eventsForRecord(object: RecordTarget["object"], id: string): Promise<RecordEvents | null> {
  try {
    return await recordEvents(object, id);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Couldn't read a record's events", error);
    return null;
  }
}

async function readEvents(q: Queryable, viewer: Viewer, search: EventSearch, record: RecordTarget | null, timeZone: string): Promise<FoundEvents> {
  const now = new Date();
  // Days are the person's, on their own zone (the firm's until they pick one).
  const today = zonedParts(now, timeZone).date;
  const from = search.from && rangeFor([search.from], timeZone).from;
  const to = search.to && rangeFor([search.to], timeZone).to;

  const params: unknown[] = [];
  const p = (value: unknown) => `$${params.push(value)}`;
  const firm = p(viewer.firm.id);
  const where = [
    `e.workspace_id = ${firm}`,
    "e.deleted_at is null",
    // An exception goes with its series to the trash.
    "(e.series_id is null or not exists (select 1 from public.events d where d.id = e.series_id and d.deleted_at is not null))",
  ];
  if (record?.object === "matter") where.push(`e.matter_id = ${p(record.id)}::uuid`);
  if (record?.object === "client") {
    const client = p(record.id);
    where.push(`(e.client_id = ${client}::uuid or e.matter_id in (select m.id from public.matters m where m.client_id = ${client}::uuid))`);
  }
  if (search.kind) where.push(`e.kind = ${p(search.kind)}::public.event_kind`);
  if (search.calendar?.startsWith("matter:")) {
    where.push(`e.matter_id = ${p(search.calendar.slice(7))}::uuid`);
  } else if (search.calendar) {
    const mine = search.calendar === "me";
    const person = p(mine ? viewer.id : search.calendar.slice(7));
    // The Deadlines calendar is the person's own too, and has the deadlines of every matter whose team they're on.
    const team = `or (e.kind = 'deadline' and exists (select 1 from public.matter_team t where t.matter_id = e.matter_id and t.user_id = ${person}::uuid))`;
    where.push(`(${person}::uuid in (e.organizer_id, e.responsible_id, e.backup_id)
      or exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = ${person}::uuid
        and (g.response <> 'no' or g.user_id = ${p(viewer.id)}::uuid)) ${mine ? team : ""})`);
  }
  // A series' times are worked out from its rule, below.
  if (search.from) {
    where.push(`(e.recurrence is not null or case when e.all_day then e.end_date > ${p(search.from)}::date else e.ends_at > ${p(from)}::timestamptz end)`);
  }
  if (search.to) {
    where.push(`(e.recurrence is not null or case when e.all_day then e.start_date <= ${p(search.to)}::date else e.starts_at < ${p(to)}::timestamptz end)`);
  }
  const words = searchWords(search.q);
  for (const word of words) where.push(`said.folded like ${p(like(word))}`);

  // Read once, then split three ways: what's coming up, what's past, and the series.
  const read = await rows<Row>(
    q,
    `with invited as materialized (
       select g.event_id, string_agg(concat_ws(' ', gp.display_name, gp.email), ' | ') as names
       from public.event_guests g join public.profiles gp on gp.id = g.user_id
       where g.workspace_id = ${firm} and ${words.length > 0}
       group by g.event_id
     ), hit as materialized (
       select e.id, e.kind::text as kind, e.title, e.all_day as "allDay", e.starts_at as "startsAt", e.ends_at as "endsAt",
         e.start_date as "startDate", e.end_date as "endDate", e.time_zone as "timeZone", e.location, e.recurrence,
         e.series_id as "seriesId", e.occurrence, e.done_at is not null as done, e.visibility = 'private' as private,
         case when e.kind = 'deadline' and e.critical and e.done_at is null then nullif(public.deadline_review(e) ->> 'state', 'confirmed') end as review,
         e.organizer_id as "organizerId", coalesce(nullif(o.display_name, ''), o.email, 'Former member') as "organizerName",
         case when c.id is null then null else jsonb_build_object('id', c.id, 'name', c.name) end as client,
         case when m.id is null then null else jsonb_build_object('id', m.id, 'name', m.name) end as matter,
         case when e.all_day then e.start_date::timestamp at time zone ${p(timeZone)} else e.starts_at end as begins,
         case when e.all_day then e.end_date <= ${p(today)}::date else e.ends_at <= ${p(now.toISOString())}::timestamptz end as over
       from public.events e
       left join public.clients c on c.id = e.client_id
       left join public.matters m on m.id = e.matter_id
       left join public.profiles o on o.id = e.organizer_id
       left join public.profiles r on r.id = e.responsible_id
       left join public.profiles b on b.id = e.backup_id
       left join invited i on i.event_id = e.id
       cross join lateral (select ${words.length ? SAID : "''"} as text offset 0) plain
       cross join lateral (select ${FOLDED} as folded offset 0) said
       where ${where.join(" and ")}
     )
     (select 'next' as list, hit.* from hit where recurrence is null and not over order by begins, id limit ${MOST + 1})
     union all
     (select 'last' as list, hit.* from hit where recurrence is null and over order by begins desc, id limit ${MOST + 1})
     union all
     (select 'series' as list, hit.* from hit where recurrence is not null order by begins desc, id limit ${MOST_SERIES})`,
    params,
  );
  const listed = (list: Row["list"]) => read.filter((r) => r.list === list);
  const series = listed("series");
  const skips = await exceptionKeys(q, viewer.firm.id, series.map((s) => s.id));

  const repeating = series.flatMap((row): FoundEvent[] => {
    const s = seriesOf(row);
    const nearest = s && nearestOccurrence(s, { from, to, now: now.toISOString(), timeZone }, skips.get(row.id));
    if (!s || !nearest) return [];
    const { key, ...when } = nearest;
    const firstDay = s.allDay ? s.startDate : zonedParts(new Date(s.startsAt), s.timeZone).date;
    return [{ ...found(row), ...when, seriesId: row.id, occurrence: key, repeats: describeRepeat(s.rule, firstDay) }];
  });

  const starts = (e: FoundEvent) => Date.parse(e.startsAt ?? rangeFor([e.startDate!], timeZone).from);
  const isOver = (e: FoundEvent) => (e.allDay ? e.endDate! <= today : Date.parse(e.endsAt!) <= now.getTime());
  const upcoming = [...listed("next").map(found), ...repeating.filter((e) => !isOver(e))].sort((a, b) => starts(a) - starts(b) || a.id.localeCompare(b.id));
  const past = [...listed("last").map(found), ...repeating.filter(isOver)].sort((a, b) => starts(b) - starts(a) || a.id.localeCompare(b.id));
  return {
    upcoming: upcoming.slice(0, MOST),
    past: past.slice(0, MOST),
    // Past the series it reads, some may be missing from what's coming up.
    more: { upcoming: upcoming.length > MOST || series.length === MOST_SERIES, past: past.length > MOST },
  };
}

/** A row as a result: one event, at its own time. */
function found(r: Row): FoundEvent {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    allDay: r.allDay,
    startsAt: iso(r.startsAt),
    endsAt: iso(r.endsAt),
    startDate: r.startDate,
    endDate: r.endDate,
    location: r.location,
    client: r.client,
    matter: r.matter,
    organizer: { id: r.organizerId, name: r.organizerName },
    seriesId: r.seriesId,
    occurrence: r.occurrence,
    repeats: null,
    done: r.done,
    private: r.private,
    review: r.review,
  };
}
