import "server-only";
import { occurrences, parseRule, zonedTime, type GuestResponse, type Occurrence, type Series } from "@spector/core";
import type { Queryable } from "@spector/db";
import { rows } from "@/server/sql";

/*
 * Repeating events (M2, Slice 4b) as the server reads them. A series is one row with a rule; @spector/core works out
 * its occurrences for the range on screen, less the keys of its exceptions (an occurrence changed or deleted on its
 * own, which is a row of its own). Each guest answers the series and, beside it, single occurrences.
 */

/** The columns a series is worked out from. */
export interface SeriesColumns {
  allDay: boolean;
  startsAt: string | Date | null;
  endsAt: string | Date | null;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  recurrence: string | null;
}

const iso = (at: string | Date | null) => (at === null ? null : new Date(at).toISOString());

/** A row as @spector/core's series, or null when it doesn't repeat (or its rule can't be read). */
export function seriesOf(e: SeriesColumns): Series | null {
  const rule = e.recurrence ? parseRule(e.recurrence) : null;
  if (!rule) return null;
  if (e.allDay) return e.startDate && e.endDate ? { allDay: true, startDate: e.startDate, endDate: e.endDate, timeZone: e.timeZone, rule } : null;
  const startsAt = iso(e.startsAt);
  const endsAt = iso(e.endsAt);
  return startsAt && endsAt ? { allDay: false, startsAt, endsAt, timeZone: e.timeZone, rule } : null;
}

/** An exception's series' first key (`sp` is the series), as SQL. */
export const SERIES_FIRST = `case when sp.id is null then null when sp.all_day then to_char(sp.start_date, 'YYYY-MM-DD')
  else to_char(sp.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end as "seriesFirst"`;

/** A series' first occurrence's key: its start. */
export function firstKey(e: Omit<SeriesColumns, "recurrence">): string | null {
  return e.allDay ? e.startDate : iso(e.startsAt);
}

/**
 * The keys of each series' exceptions, live or deleted, by series: what working out its occurrences leaves out. Read
 * through series_exceptions, so an exception the person can't read is left out too (it shows as Busy, or not at all).
 */
export async function exceptionKeys(q: Queryable, firmId: string, seriesIds: string[]): Promise<Map<string, Set<string>>> {
  const bySeries = new Map<string, Set<string>>();
  if (seriesIds.length === 0) return bySeries;
  const listed = await rows<{ series_id: string; occurrence: string }>(q, "select series_id, occurrence from public.series_exceptions($1, $2::uuid[])", [firmId, seriesIds]);
  for (const { series_id, occurrence } of listed) bySeries.set(series_id, (bySeries.get(series_id) ?? new Set()).add(occurrence));
  return bySeries;
}

/** Whether a series was changed on its own at other occurrences: before the one in hand, and after it. */
export interface SingleChanges {
  before: boolean;
  after: boolean;
}

/**
 * Where each series was changed on its own, by series: the keys of its live exceptions and of occurrences a guest
 * answered by themselves, in order. A new rule or time for all events, or a change to this and following, loses those
 * (an occurrence deleted on its own stays deleted, so it isn't one).
 */
export async function singleChangeKeys(q: Queryable, firmId: string, seriesIds: string[]): Promise<Map<string, string[]>> {
  const bySeries = new Map<string, string[]>();
  if (seriesIds.length === 0) return bySeries;
  const listed = await rows<{ id: string; occurrence: string }>(
    q,
    `select series_id as id, occurrence from public.events where workspace_id = $1 and series_id = any($2::uuid[]) and deleted_at is null
     union
     select event_id, occurrence from public.event_occurrence_answers where workspace_id = $1 and event_id = any($2::uuid[])
     order by 1, 2`,
    [firmId, seriesIds],
  );
  for (const { id, occurrence } of listed) bySeries.set(id, [...(bySeries.get(id) ?? []), occurrence]);
  return bySeries;
}

/** What "all events" or "this and following" would lose, from the occurrence at `key`. Keys sort as they fall. */
export function changesAround(keys: string[] | undefined, key: string): SingleChanges {
  return { before: keys?.some((k) => k < key) ?? false, after: keys?.some((k) => k > key) ?? false };
}

export interface OccurrenceAnswer {
  response: Exclude<GuestResponse, "needs_action">;
  note: string | null;
}

/** Guests' answers to single occurrences, by series, then by `${occurrence} ${guest}`. */
export async function occurrenceAnswers(q: Queryable, seriesIds: string[]): Promise<Map<string, Map<string, OccurrenceAnswer>>> {
  const bySeries = new Map<string, Map<string, OccurrenceAnswer>>();
  if (seriesIds.length === 0) return bySeries;
  const listed = await rows<OccurrenceAnswer & { eventId: string; occurrence: string; userId: string }>(
    q,
    `select event_id as "eventId", occurrence, user_id as "userId", response, note
     from public.event_occurrence_answers where event_id = any($1::uuid[])`,
    [seriesIds],
  );
  for (const { eventId, occurrence, userId, response, note } of listed) {
    const answers = bySeries.get(eventId) ?? new Map<string, OccurrenceAnswer>();
    answers.set(`${occurrence} ${userId}`, { response, note });
    bySeries.set(eventId, answers);
  }
  return bySeries;
}

/** One occurrence's guests: the series' guests, each with their answer to it when they gave one. */
export function guestsAt<G extends { id: string; response: GuestResponse; note: string | null }>(
  guests: G[],
  answers: Map<string, OccurrenceAnswer> | undefined,
  key: string,
): G[] {
  if (!answers?.size) return guests;
  return guests.map((g) => {
    const a = answers.get(`${key} ${g.id}`);
    return a ? { ...g, response: a.response, note: a.note } : g;
  });
}

/**
 * Whether an occurrence is someone's busy time: by `attending`, the occurrences where that differs from the series,
 * else by `attends`, for the series (always true for its organizer). Busy rows carry nothing more of anyone's answer.
 */
export function attends(series: boolean, attending: Record<string, boolean> | null | undefined, key: string): boolean {
  return attending?.[key] ?? series;
}

/** The occurrences of a busy row from busy_blocks or member_busy in a range: its own times when it doesn't repeat. */
export function busyOccurrences(
  b: { all_day: boolean; starts_at: string | Date | null; ends_at: string | Date | null; start_date: string | null; end_date: string | null; time_zone: string; recurrence: string | null; skips: string[]; attends: boolean; attending: Record<string, boolean> | null },
  range: { from: string; to: string; timeZone: string },
): Omit<Occurrence, "key">[] {
  const shape = { allDay: b.all_day, startsAt: b.starts_at, endsAt: b.ends_at, startDate: b.start_date, endDate: b.end_date, timeZone: b.time_zone, recurrence: b.recurrence };
  if (!b.recurrence) return [{ startsAt: iso(b.starts_at), endsAt: iso(b.ends_at), startDate: b.start_date, endDate: b.end_date }];
  const s = seriesOf(shape);
  if (!s) return [];
  return occurrences(s, range, new Set(b.skips)).filter((o) => attends(b.attends, b.attending, o.key));
}

/** An occurrence's instants: its own when timed, midnight to midnight on the firm's clock when all-day. */
export function instantsOf(o: Omit<Occurrence, "key">, firmZone: string): { from: string; to: string } {
  return o.startsAt && o.endsAt ? { from: o.startsAt, to: o.endsAt } : { from: zonedTime(o.startDate!, "00:00", firmZone), to: zonedTime(o.endDate!, "00:00", firmZone) };
}
