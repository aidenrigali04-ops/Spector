import "server-only";
import { addDays, lastOccurrenceDay, occurrenceAt, occurrences, zonedParts, zonedTime, type EventInput, type GuestResponse, type Occurrence, type Series } from "@spector/core";
import type { Queryable } from "@spector/db";
import { row } from "@/server/sql";
import { firstKey, seriesOf, type SeriesColumns } from "./series";

/*
 * Changing a repeating event (M2, Slice 4b), for the calendar's actions. The question comes after the change, as in
 * Google Calendar: this event (an exception: the series' fields with the change, keyed by the occurrence's original
 * start), this and following (the series ends the day before and a new one starts there), or all events (the series
 * itself; a new rule, time or date drops the occurrences changed on their own, which no longer line up).
 */

export type Scope = "this" | "following" | "all";
export const SCOPES: readonly Scope[] = ["this", "following", "all"];

export type MoveTo = { startsAt: string; endsAt: string } | { startDate: string; endDate: string };

/**
 * What a change did, so Undo can put the rows back as they were, each by an ordinary change the person may make:
 * take away the exception it made, restore from the trash, put back a series' rule, move back, or answer as before.
 * A change that dropped occurrences changed on their own, or made a new series, has none (the question said so first).
 */
export type EventUndo =
  | { drop: string }
  | { restore: string }
  | { rule: { id: string; recurrence: string } }
  | { move: { id: string; to: MoveTo; scope?: Scope; at?: string } }
  | {
      answer: {
        id: string;
        /** One occurrence's answer (none: it follows the series); else the series' and its single occurrences'. */
        at?: string;
        response: GuestResponse | null;
        note: string | null;
        occurrences?: { at: string; response: GuestResponse; note: string | null }[];
      };
    };

/** The table's columns in the order `eventValues` gives them. */
export const EVENT_COLUMNS = [
  "kind",
  "title",
  "all_day",
  "starts_at",
  "ends_at",
  "start_date",
  "end_date",
  "time_zone",
  "location",
  "video_url",
  "client_id",
  "matter_id",
  "visibility",
  "description",
  "court",
  "judge",
  "courtroom",
  "deponent",
  "court_reporter",
  "responsible_id",
  "backup_id",
  "rule",
  "trigger_event",
  "trigger_date",
  "count_days",
  "critical",
  "jurisdiction",
  "trigger_source",
  "decline_invites",
  "decline_note",
  "recurrence",
  "repeats_until",
] as const;

/** The day a series' last occurrence touches, for repeats_until (the database sets it for a rule ending on a day). */
export function repeatsUntil(e: SeriesColumns): string | null {
  const s = seriesOf(e);
  return s ? lastOccurrenceDay(s) : null;
}

/** An event's values in EVENT_COLUMNS' order. */
export function eventValues(v: EventInput): unknown[] {
  return [
    v.kind,
    v.title,
    v.allDay,
    v.startsAt,
    v.endsAt,
    v.startDate,
    v.endDate,
    v.timeZone,
    v.location,
    v.videoUrl,
    v.clientId,
    v.matterId,
    v.visibility,
    v.description,
    v.court,
    v.judge,
    v.courtroom,
    v.deponent,
    v.courtReporter,
    v.responsibleId,
    v.backupId,
    v.rule,
    v.triggerEvent,
    v.triggerDate,
    v.countDays,
    v.critical,
    v.jurisdiction,
    v.triggerSource,
    v.declineInvites,
    v.declineNote,
    v.recurrence,
    repeatsUntil(v),
  ];
}

/** The columns an exception doesn't take: it never repeats. */
const ONE_OFF = new Set<string>(["recurrence", "repeats_until"]);
export const EXCEPTION_COLUMNS = EVENT_COLUMNS.filter((c) => !ONE_OFF.has(c));
/** What an exception or a split-off series copies from its series: everything but the times and the rule. */
const COPIED = EVENT_COLUMNS.filter((c) => !ONE_OFF.has(c) && !["all_day", "starts_at", "ends_at", "start_date", "end_date"].includes(c));
export const COPIED_COLUMNS: readonly string[] = COPIED;

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** An event as a change to a series reads it. */
export interface EventLite extends SeriesColumns {
  id: string;
  startsAt: string | null;
  endsAt: string | null;
  seriesId: string | null;
  occurrence: string | null;
  organizerId: string;
}

/** What an EventLite is read from, of `public.events e`. */
export const LITE = `e.id, e.all_day as "allDay", to_char(e.starts_at at time zone 'UTC', ${ISO}) as "startsAt",
  to_char(e.ends_at at time zone 'UTC', ${ISO}) as "endsAt", to_char(e.start_date, 'YYYY-MM-DD') as "startDate",
  to_char(e.end_date, 'YYYY-MM-DD') as "endDate", e.time_zone as "timeZone", e.recurrence, e.series_id as "seriesId",
  e.occurrence, e.organizer_id as "organizerId"`;

export const readLite = (q: Queryable, firmId: string, id: string) =>
  row<EventLite>(q, `select ${LITE} from public.events e where e.id = $1 and e.workspace_id = $2 and e.deleted_at is null`, [id, firmId]);

/** One occurrence of a series a change is for. */
export interface Target {
  series: EventLite & { recurrence: string };
  s: Series;
  key: string;
  /** Its times as the series has them. */
  original: Omit<Occurrence, "key">;
  /** The live exception standing for it, when it was changed on its own. */
  exception: EventLite | null;
  /** Whether it's the series' first occurrence, where "this and following" is all of them. */
  first: boolean;
}

/**
 * The occurrence a change is for: a series' at `at` (else its first), or an exception's own. "single" for an event
 * that doesn't repeat; null for none the person reads, an occurrence deleted on its own, or a key that isn't one.
 */
export async function findOccurrence(q: Queryable, firmId: string, id: string, at?: string): Promise<Target | "single" | null> {
  const e = await readLite(q, firmId, id);
  if (!e) return null;
  let series: EventLite | null = e;
  let key = at;
  let exception: EventLite | null = null;
  if (e.seriesId) {
    if (at !== undefined && at !== e.occurrence) return null;
    series = await readLite(q, firmId, e.seriesId);
    key = e.occurrence!;
    exception = e;
  } else if (!e.recurrence) {
    return "single";
  }
  if (!series?.recurrence) return null;
  const s = seriesOf(series);
  const start = firstKey(series);
  key ??= start ?? undefined;
  if (!s || !key) return null;
  const original = occurrenceAt(s, key);
  if (!original) return null;
  if (!exception) {
    const changed = await row<{ id: string; deleted: boolean }>(q, "select id, deleted_at is not null as deleted from public.events where series_id = $1 and occurrence = $2", [
      series.id,
      key,
    ]);
    if (changed?.deleted) return null;
    if (changed) exception = await readLite(q, firmId, changed.id);
  }
  const times = { startsAt: original.startsAt, endsAt: original.endsAt, startDate: original.startDate, endDate: original.endDate };
  return { series: series as Target["series"], s, key, original: times, exception, first: key === start };
}

/** An occurrence's times as an exception or a series row stores them. */
export const timesOf = (o: { startsAt: string | null; endsAt: string | null; startDate: string | null; endDate: string | null }) => [o.startsAt, o.endsAt, o.startDate, o.endDate];

/**
 * Makes the exception for an occurrence: the series' fields at these times, with its guests and their answers (the
 * database keeps each one's answer to that occurrence, else to the series, and invites nobody again).
 */
export async function insertException(q: Queryable, firmId: string, t: Target, when: Omit<Occurrence, "key">): Promise<string> {
  const made = await row<{ id: string }>(
    q,
    `insert into public.events (workspace_id, series_id, occurrence, all_day, starts_at, ends_at, start_date, end_date, ${COPIED.join(", ")})
     select s.workspace_id, s.id, $3, s.all_day, $4::timestamptz, $5::timestamptz, $6::date, $7::date, ${COPIED.map((c) => `s.${c}`).join(", ")}
     from public.events s where s.id = $1 and s.workspace_id = $2 and s.deleted_at is null
     returning id`,
    [t.series.id, firmId, t.key, ...timesOf(when)],
  );
  await copyGuests(q, t.series.id, made!.id);
  return made!.id;
}

/**
 * Copies a series' guests onto another event: those who can still open its matter or client. Some have left the firm, or
 * covered for a colleague until last week, and the database refuses a list with any of them on it.
 */
async function copyGuests(q: Queryable, from: string, to: string): Promise<void> {
  await q.query(
    `insert into public.event_guests (event_id, workspace_id, user_id)
     select t.id, g.workspace_id, g.user_id
     from public.event_guests g
     join public.events t on t.id = $2 and t.workspace_id = g.workspace_id
     where g.event_id = $1 and private.linked_visible_to(g.user_id, t.workspace_id, t.client_id, t.matter_id)
     on conflict (event_id, user_id) do nothing`,
    [from, to],
  );
}

/**
 * Starts a new series where one splits ("this and following" on a drag): the old one's fields at the new times, with
 * this rule, and a copy of its guest list (who are invited to the new series).
 */
export async function insertSplit(q: Queryable, firmId: string, t: Target, when: Omit<Occurrence, "key">, rule: string): Promise<string> {
  const until = repeatsUntil({ ...t.series, ...when, allDay: when.startDate !== null, recurrence: rule });
  const made = await row<{ id: string }>(
    q,
    `insert into public.events (workspace_id, all_day, starts_at, ends_at, start_date, end_date, recurrence, repeats_until, ${COPIED.join(", ")})
     select s.workspace_id, $7::date is not null and $3::timestamptz is null, $3::timestamptz, $4::timestamptz, $5::date, $6::date, $8, $9::date,
       ${COPIED.map((c) => `s.${c}`).join(", ")}
     from public.events s where s.id = $1 and s.workspace_id = $2 and s.deleted_at is null
     returning id`,
    [t.series.id, firmId, ...timesOf(when), when.startDate, rule, until],
  );
  await copyGuests(q, t.series.id, made!.id);
  return made!.id;
}

/**
 * Takes away a series' exceptions and its guests' answers to single occurrences: all of them, or those from `key` on.
 * Says how many went.
 */
export async function dropChanges(q: Queryable, seriesId: string, key?: string): Promise<number> {
  const from = key ?? null;
  const gone = await q.query("delete from public.events where series_id = $1 and ($2::text is null or occurrence >= $2) returning id", [seriesId, from]);
  const answers = await q.query("delete from public.event_occurrence_answers where event_id = $1 and ($2::text is null or occurrence >= $2) returning event_id", [seriesId, from]);
  return gone.rows.length + answers.rows.length;
}

/** The days, on the series' clock, of its occurrences deleted on their own: all, or those from `key` on. */
export async function deletedDays(q: Queryable, series: EventLite, key?: string): Promise<string[]> {
  const r = await q.query<{ occurrence: string }>(
    "select occurrence from public.events where series_id = $1 and deleted_at is not null and ($2::text is null or occurrence >= $2) order by occurrence",
    [series.id, key ?? null],
  );
  return r.rows.map((x) => (series.allDay ? x.occurrence : zonedParts(new Date(x.occurrence), series.timeZone).date));
}

/**
 * Deletes again, on a series, its occurrences on these days moved by `shift` days. A change that drops the occurrences
 * changed on their own keeps the ones deleted on their own off the calendar, moving with the series, wherever the
 * series still has one that day.
 */
export async function deleteAgain(q: Queryable, firmId: string, seriesId: string, days: string[], shift: number): Promise<void> {
  if (days.length === 0) return;
  const series = await readLite(q, firmId, seriesId);
  const s = series && seriesOf(series);
  if (!s) return;
  for (const d of days) {
    const day = addDays(d, shift);
    const range = { from: zonedTime(day, "00:00", s.timeZone), to: zonedTime(addDays(day, 1), "00:00", s.timeZone), timeZone: s.timeZone };
    const o = occurrences(s, range).find((x) => (x.startDate ?? zonedParts(new Date(x.startsAt!), s.timeZone).date) === day);
    const t = o ? await findOccurrence(q, firmId, seriesId, o.key) : null;
    if (!t || t === "single" || t.exception) continue;
    const id = await insertException(q, firmId, t, t.original);
    await q.query("update public.events set deleted_at = now() where id = $1 and workspace_id = $2", [id, firmId]);
  }
}

/** Puts a rule on a series, with the day it lasts until. */
export async function setRule(q: Queryable, firmId: string, series: EventLite, rule: string): Promise<boolean> {
  const r = await q.query("update public.events set recurrence = $3, repeats_until = $4 where id = $1 and workspace_id = $2 and deleted_at is null returning id", [
    series.id,
    firmId,
    rule,
    repeatsUntil({ ...series, recurrence: rule }),
  ]);
  return r.rows.length > 0;
}

/**
 * Makes an event's guest list this one: new guests are invited, removed ones taken off, and everyone else's answer kept.
 * Only the new rows are written, so the insert checks (which a guest who has left the firm would fail) skip the rest.
 */
export async function saveGuests(q: Queryable, firmId: string, eventId: string, guests: string[]): Promise<void> {
  await q.query("delete from public.event_guests where event_id = $1 and workspace_id = $2 and user_id <> all($3::uuid[])", [eventId, firmId, guests]);
  if (guests.length === 0) return;
  await q.query(
    `insert into public.event_guests (event_id, workspace_id, user_id)
     select $1, $2, g from unnest($3::uuid[]) as g
     where not exists (select 1 from public.event_guests eg where eg.event_id = $1 and eg.user_id = g)
     on conflict (event_id, user_id) do nothing`,
    [eventId, firmId, guests],
  );
}
