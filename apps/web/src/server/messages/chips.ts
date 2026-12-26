import "server-only";
import { describeRepeat, DISPLAY_STATUS_LABELS, eventWhen, formatMoney, longDay, nearestOccurrence, zonedParts, type CalendarPrefs, type DisplayStatus } from "@spector/core";
import { namedText, type MessageBody, type MessageRecord, type RecordKind } from "@spector/core/messages";
import type { Queryable } from "@spector/db";
import { filingLabel } from "@/components/docs/filing";
import { calendarPrefsOn } from "@/server/calendar/preferences";
import { exceptionKeys, seriesOf, type SeriesColumns } from "@/server/calendar/series";
import { searchMentionsOn } from "@/server/docs/mentions";
import { docsSearchPattern, filingOf } from "@/server/docs/queries";
import { asViewer, row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * The records messages name: a chip picked with @, or a link that unfolds into a card (an invoice or a meeting only
 * comes this way). A message holds only a record's kind and id. What it's called is read as the viewer, each time the
 * message is, so a client's or a matter's name never reaches someone who may not open it, whoever wrote it down.
 */

/**
 * SQL: what record `k` (kind, id) is called, when it's there and open to the viewer. No row otherwise. A client that was
 * merged is the one it went into (`kept`), until it's restored.
 */
const CALLED = `select cl.name as title, null::uuid as kept from public.clients cl where k.kind = 'client' and cl.id = k.id and cl.deleted_at is null
    union all select cl.name, cl.id from public.clients gone join public.clients cl on cl.id = private.merged_to('client', gone.id)
              where k.kind = 'client' and gone.id = k.id and gone.deleted_at is not null and cl.deleted_at is null
    union all select mt.name, null from public.matters mt where k.kind = 'matter' and mt.id = k.id and mt.deleted_at is null
    union all select coalesce(nullif(btrim(dc.title), ''), 'Untitled document'), null from public.documents dc where k.kind = 'document' and dc.id = k.id and dc.deleted_at is null
    union all select ev.title, null from public.events ev where k.kind = 'event' and ev.id = k.id and ev.deleted_at is null`;

const RECORD_NODES = `'lax $.** ? (@.type == "record")'`;
const UUID = "'^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$'";

/** SQL: the records that the chips in `body` name and the viewer may open, as JSON; null when it has no chips. */
export const recordsIn = (body: string) => `case when ${body} @? ${RECORD_NODES} then (
      select json_agg(json_strip_nulls(json_build_object('kind', k.kind, 'id', k.id, 'title', t.title, 'mergedInto', t.kept)))
      from (select distinct n #>> '{attrs,kind}' as kind, case when n #>> '{attrs,id}' ~* ${UUID} then (n #>> '{attrs,id}')::uuid end as id
            from jsonb_path_query(${body}, ${RECORD_NODES}) n) k
      cross join lateral (${CALLED}) t) end`;

export type Chips = { body: MessageBody; records: MessageRecord[] | null } | null;

/** SQL: what `withNames` takes to name the chips in `body`; null when it has none. */
export const chipsIn = (body: string) => `case when ${body} @? ${RECORD_NODES} then json_build_object('body', ${body}, 'records', ${recordsIn(body)}) end`;

/** A line about a message, for where its plain text is shown: its chips by name, for the viewer who may open them. */
export function withNames<T extends { text: string; chips: Chips }>({ chips, ...line }: T): Omit<T, "chips"> {
  return chips ? { ...line, text: namedText(chips.body, chips.records, line.text) } : line;
}

export interface RecordCard {
  title: string;
  /** A line about it: a matter's number, where a document is filed, when an event is, what an invoice is for. */
  detail: string | null;
  /** As on a chip's record. */
  mergedInto?: string;
}

/** What cards say of these records, by id, for those that are there and open to the viewer. */
export async function recordCards(q: Queryable, viewer: Viewer, wanted: readonly { kind: RecordKind; id: string }[]): Promise<Map<string, RecordCard>> {
  const firm = viewer.firm.id;
  const cards = new Map<string, RecordCard>();
  const read = async <T extends { id: string }>(kind: RecordKind, sql: string, card: (r: T) => RecordCard) => {
    const ids = wanted.filter((w) => w.kind === kind).map((w) => w.id);
    if (!ids.length) return;
    for (const r of await rows<T>(q, sql, [ids, firm])) cards.set(r.id, card(r));
  };
  await read<{ id: string; title: string; kept: string | null }>(
    "client",
    `select k.id, t.title, t.kept from (select c.id, 'client' as kind from public.clients c where c.id = any($1::uuid[]) and c.workspace_id = $2) k
     cross join lateral (${CALLED}) t`,
    (c) => ({ title: c.title, detail: null, ...(c.kept && { mergedInto: c.kept }) }),
  );
  await read<{ id: string; name: string; number: string | null }>(
    "matter",
    "select m.id, m.name, m.number from public.matters m where m.id = any($1::uuid[]) and m.workspace_id = $2 and m.deleted_at is null",
    (m) => ({ title: m.name, detail: m.number }),
  );
  await read<{ id: string; title: string | null } & Parameters<typeof filingOf>[0]>(
    "document",
    `select d.id, d.title, d.client_id, d.client_name, d.matter_id, d.matter_number, d.matter_title
     from public.document_index d where d.id = any($1::uuid[]) and d.workspace_id = $2 and d.deleted_at is null`,
    (d) => ({ title: d.title || "Untitled document", detail: filingLabel(filingOf(d)) }),
  );
  await read<{ id: string; number: string | null; status: DisplayStatus; client: string; total: number }>(
    "invoice",
    `select v.id, v.number, v.display_status as status, v.client_name as client, v.total_cents::float8 as total
     from public.invoice_index v where v.id = any($1::uuid[]) and v.workspace_id = $2`,
    (v) => ({ title: v.number ? `Invoice ${v.number}` : "Draft invoice", detail: `${v.client} · ${formatMoney(v.total)} · ${DISPLAY_STATUS_LABELS[v.status]}` }),
  );
  if (wanted.some((w) => w.kind === "event" || w.kind === "meeting")) {
    const prefs = await calendarPrefsOn(q, viewer);
    // A meeting's card says when it is, as an event's does.
    await read<EventRow & { canceled: boolean }>(
      "meeting",
      `select s.id, s.title, false as "allDay", s.starts_at as "startsAt", s.ends_at as "endsAt", null as "startDate", null as "endDate",
         s.time_zone as "timeZone", null as recurrence, null as "seriesId", null as occurrence, s.state = 'canceled' as canceled
       from public.meeting_sessions s where s.id = any($1::uuid[]) and s.workspace_id = $2`,
      ({ canceled, ...m }) => {
        const card = eventCard(m, prefs);
        return canceled ? { ...card, detail: `${card.detail} · Canceled` } : card;
      },
    );
    await read<EventRow>("event", `select ${EVENT_COLUMNS} from public.events e where e.id = any($1::uuid[]) and e.workspace_id = $2 and e.deleted_at is null`, (e) => eventCard(e, prefs));
  }
  return cards;
}

type EventRow = SeriesColumns & { id: string; title: string; seriesId: string | null; occurrence: string | null };
const EVENT_COLUMNS = `e.id, e.title, e.all_day as "allDay", e.starts_at as "startsAt", e.ends_at as "endsAt", e.start_date as "startDate",
  e.end_date as "endDate", e.time_zone as "timeZone", e.recurrence, e.series_id as "seriesId", e.occurrence`;

/** The day an event starts, on a zone's clocks. */
const dayOf = (e: Pick<SeriesColumns, "startsAt" | "startDate">, timeZone: string) => e.startDate ?? zonedParts(new Date(e.startsAt!), timeZone).date;

/** An event and when it is, on the viewer's clocks: "Monday, December 28 · 10:00 – 11:00 AM", with the year when it isn't this one, or how it repeats. */
function eventCard(e: EventRow, { timeZone, clock }: CalendarPrefs): RecordCard {
  const series = seriesOf(e);
  if (series) return { title: e.title, detail: describeRepeat(series.rule, dayOf(e, series.timeZone)) };
  const at = (time: string | Date | null) => time && new Date(time).toISOString();
  const day = dayOf(e, timeZone);
  const when = eventWhen({ ...e, startsAt: at(e.startsAt), endsAt: at(e.endsAt) }, timeZone, clock);
  const thisYear = day.slice(0, 4) === zonedParts(new Date(), timeZone).date.slice(0, 4);
  return { title: e.title, detail: thisYear ? when : when.replace(longDay(day), `${longDay(day)}, ${day.slice(0, 4)}`) };
}

/** Where an event is on the calendar: its card on its day, or on its next one when it repeats. Null when it isn't there for the viewer. */
export async function eventOnCalendar(id: string): Promise<string | null> {
  return asViewer(async (q, viewer) => {
    const e = await row<EventRow>(q, `select ${EVENT_COLUMNS} from public.events e where e.id = $1 and e.workspace_id = $2 and e.deleted_at is null`, [id, viewer.firm.id]);
    if (!e) return null;
    const { timeZone } = await calendarPrefsOn(q, viewer);
    const series = seriesOf(e);
    const skip = series ? (await exceptionKeys(q, viewer.firm.id, [id])).get(id) : undefined;
    const next = series && nearestOccurrence(series, { from: null, to: null, now: new Date().toISOString(), timeZone }, skip);
    return `/calendar?date=${dayOf(next ?? e, timeZone)}&event=${id}${next ? `&at=${encodeURIComponent(next.key)}` : ""}`;
  });
}

export interface FoundRecord extends RecordCard {
  kind: RecordKind;
  id: string;
}

const EVENTS_AT_MOST = 5;

/**
 * What @ finds besides people: the clients, matters, documents and events the viewer may open whose name has what's
 * typed (a matter by its number or its client's name too), a few of each. Events that are coming up go first, the
 * soonest of them at the top. One changed on its own is found as the event that repeats.
 */
export async function findRecords(typed: string): Promise<FoundRecord[]> {
  const pattern = docsSearchPattern(typed);
  if (!pattern) return [];
  return asViewer(async (q, viewer) => {
    const { client, matter, document } = await searchMentionsOn(q, viewer, typed);
    const prefs = await calendarPrefsOn(q, viewer);
    const events = await rows<EventRow>(
      q,
      `select ${EVENT_COLUMNS} from public.events e
       cross join lateral (select coalesce(e.starts_at, e.start_date::timestamp at time zone $3) as begins,
                                  e.recurrence is null and coalesce(e.ends_at, e.end_date::timestamp at time zone $3) <= now() as over) t
       where e.workspace_id = $1 and e.deleted_at is null and e.series_id is null and private.fold(e.title) like $2
       order by t.over, case when not t.over then t.begins end, t.begins desc, e.id limit ${EVENTS_AT_MOST}`,
      [viewer.firm.id, pattern, prefs.timeZone],
    );
    const found = (kind: RecordKind, list: { id: string; label: string; detail: string | null }[]) => list.map(({ id, label, detail }): FoundRecord => ({ kind, id, title: label, detail }));
    return [...found("client", client), ...found("matter", matter), ...found("document", document), ...events.map((e): FoundRecord => ({ kind: "event", id: e.id, ...eventCard(e, prefs) }))];
  });
}
