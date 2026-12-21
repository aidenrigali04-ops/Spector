import "server-only";
import { occurrenceAt, occurrences, type EventKind, type EventVisibility, type GuestResponse } from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, row, rows } from "@/server/sql";
import { changesAround, exceptionKeys, firstKey, guestsAt, occurrenceAnswers, SERIES_FIRST, seriesOf, singleChangeKeys, type SingleChanges } from "./series";
import { DEADLINE_COLUMNS, type DeadlineColumns, type DeadlineInfo, deadlineOf, type Guest, guestsOf, mayChange, type Named, splitDeadline } from "./week";

/*
 * One event as the editor reads it (M2, Slice 2): every field, the names of its client, matter and organizer, and
 * whether the person reading may change it. Row-level security decides who reads it at all: someone who can't
 * gets null, as if there were no such event. A repeating event (Slice 4b) is read one occurrence at a time, by its
 * key; one changed on its own is its own row.
 */

export interface EditableEvent {
  id: string;
  kind: EventKind;
  title: string;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  location: string | null;
  videoUrl: string | null;
  description: string | null;
  court: string | null;
  judge: string | null;
  courtroom: string | null;
  deponent: string | null;
  courtReporter: string | null;
  visibility: EventVisibility;
  client: Named | null;
  matter: Named | null;
  organizer: Named;
  deadline: DeadlineInfo | null;
  guests: Guest[];
  /** The reader's own answer, when they're a guest. */
  myResponse: GuestResponse | null;
  /** An out of office's (Slice 4a): whether it declines invitations while it lasts, and what it says; null for every other kind. */
  declineInvites: boolean | null;
  declineNote: string | null;
  /** Its organizer changes an event, and a deadline's responsible and backup attorneys change it too. */
  canEdit: boolean;
  /** The series an occurrence (whose id is its series') or an exception (its own) belongs to; null for a single event. */
  seriesId: string | null;
  /** Its key in the series: the occurrence's original start. */
  occurrence: string | null;
  /** How the series repeats (its rule), when the person may read the series. */
  repeat: string | null;
  /** Whether it's the series' first occurrence, where "this and following" is every one. */
  firstOccurrence: boolean;
  /** For an occurrence the person may change: whether others in its series were changed on their own, before it and after. */
  singleChanges?: SingleChanges;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EventRow = Omit<EditableEvent, "client" | "matter" | "organizer" | "deadline" | "guests" | "myResponse" | "canEdit" | "repeat" | "firstOccurrence"> & DeadlineColumns & {
  recurrence: string | null;
  seriesRule: string | null;
  seriesFirst: string | null;
  clientId: string | null;
  clientName: string | null;
  matterId: string | null;
  matterName: string | null;
  organizerId: string;
  organizerName: string;
  deadlineNames: Record<string, string>;
};

/** The longest an occurrence's key is: an ISO instant. */
const KEY_MAX = 24;

/**
 * A live event the person may read, by id, or null. A series is read as one occurrence: the one at `at` (its key),
 * else its first; one changed on its own is read as its own event, one deleted on its own or a key that isn't one of
 * the series' is null.
 */
export async function readEvent(q: Queryable, firmId: string, viewerId: string, id: string, at?: string): Promise<EditableEvent | null> {
  const r = await row<EventRow>(
    q,
    `select e.id, e.kind, e.title, e.all_day as "allDay",
            to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "startsAt",
            to_char(e.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "endsAt",
            to_char(e.start_date, 'YYYY-MM-DD') as "startDate", to_char(e.end_date, 'YYYY-MM-DD') as "endDate",
            e.time_zone as "timeZone", e.location, e.video_url as "videoUrl", e.description,
            e.court, e.judge, e.courtroom, e.deponent, e.court_reporter as "courtReporter", e.visibility,
            e.decline_invites as "declineInvites", e.decline_note as "declineNote",
            e.client_id as "clientId", c.name as "clientName", e.matter_id as "matterId", m.name as "matterName",
            e.organizer_id as "organizerId",
            coalesce(nullif(p.display_name, ''), p.email, 'Former member') as "organizerName",
            ${DEADLINE_COLUMNS},
            (select coalesce(json_object_agg(x.id, coalesce(nullif(x.display_name, ''), x.email, 'Former member')), '{}'::json)
             from public.profiles x
             where x.id in (e.responsible_id, e.backup_id, e.done_by, e.prepared_by)
               or x.id in (select r.reviewer_id from public.deadline_reviews r where r.event_id = e.id)) as "deadlineNames",
            e.recurrence, e.series_id as "seriesId", e.occurrence, sp.recurrence as "seriesRule", ${SERIES_FIRST}
     from public.events e
     left join public.clients c on c.id = e.client_id
     left join public.matters m on m.id = e.matter_id
     left join public.profiles p on p.id = e.organizer_id
     left join public.events sp on sp.id = e.series_id
     where e.id = $1 and e.workspace_id = $2 and e.deleted_at is null`,
    [id, firmId],
  );
  if (!r) return null;
  let guests = (await guestsOf(q, [id])).get(id) ?? [];
  const [columns, { clientId, clientName, matterId, matterName, organizerId, organizerName, deadlineNames, recurrence, seriesRule, seriesFirst, ...event }] = splitDeadline(r);
  const { responsibleId, backupId } = columns;
  let series: Pick<EditableEvent, "seriesId" | "occurrence" | "repeat" | "firstOccurrence"> = {
    seriesId: event.seriesId,
    occurrence: event.occurrence,
    repeat: event.seriesId ? seriesRule : null,
    firstOccurrence: event.seriesId !== null && event.occurrence === seriesFirst,
  };
  if (recurrence !== null) {
    const s = seriesOf({ ...event, recurrence });
    const first = firstKey(event);
    // Opened without a key, a series opens on its first occurrence that isn't in the trash.
    const key = at ?? (s && first ? await firstLiveKey(q, s, id, first) : null);
    if (!s || !key || key.length > KEY_MAX) return null;
    if ((await exceptionKeys(q, firmId, [id])).get(id)?.has(key)) {
      const changed = await row<{ id: string }>(q, "select id from public.events where series_id = $1 and occurrence = $2 and deleted_at is null", [id, key]);
      return changed ? readEvent(q, firmId, viewerId, changed.id) : null;
    }
    const o = occurrenceAt(s, key);
    if (!o) return null;
    Object.assign(event, { startsAt: o.startsAt, endsAt: o.endsAt, startDate: o.startDate, endDate: o.endDate });
    guests = guestsAt(guests, (await occurrenceAnswers(q, [id])).get(id), key);
    series = { seriesId: id, occurrence: key, repeat: recurrence, firstOccurrence: key === first };
  }
  const canEdit = mayChange(viewerId, { kind: event.kind, organizerId, responsibleId, backupId });
  const changes =
    canEdit && series.seriesId && series.occurrence ? changesAround((await singleChangeKeys(q, firmId, [series.seriesId])).get(series.seriesId), series.occurrence) : null;
  return {
    ...event,
    ...series,
    ...(changes ? { singleChanges: changes } : {}),
    client: clientId ? { id: clientId, name: clientName ?? "Client" } : null,
    matter: matterId ? { id: matterId, name: matterName ?? "Matter" } : null,
    organizer: { id: organizerId, name: organizerName },
    deadline: deadlineOf(event.kind, columns, (id) => deadlineNames[id] ?? "Former member"),
    guests,
    myResponse: guests.find((g) => g.id === viewerId)?.response ?? null,
    canEdit,
  };
}

/** A series' first occurrence not deleted on its own, within ten years of its start; null when there's none. */
async function firstLiveKey(q: Queryable, s: NonNullable<ReturnType<typeof seriesOf>>, seriesId: string, first: string): Promise<string | null> {
  const gone = new Set(
    (await rows<{ occurrence: string }>(q, "select occurrence from public.events where series_id = $1 and deleted_at is not null", [seriesId])).map((r) => r.occurrence),
  );
  if (!gone.has(first)) return first;
  const from = s.allDay ? `${first}T00:00:00.000Z` : first;
  const to = new Date(Date.parse(from) + 3_660 * 86_400_000).toISOString();
  return occurrences(s, { from, to, timeZone: s.timeZone }, gone).find((o) => o.key >= first)?.key ?? null;
}

/** The event the editor opens, for the signed-in person: a series' occurrence at `at`, its key. */
export async function eventForEdit(id: string, at?: string): Promise<EditableEvent | null> {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  if (at !== undefined && (typeof at !== "string" || at.length > KEY_MAX)) return null;
  return asViewer((q, viewer) => readEvent(q, viewer.firm.id, viewer.id, id, at));
}

/**
 * A matter a new event starts linked to (quick create's matter, carried to the editor), with its client, if the
 * person may read it; otherwise null, and the editor starts with no matter.
 */
export async function matterLink(id: unknown): Promise<{ matter: Named; client: Named } | null> {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const r = await row<{ id: string; name: string; clientId: string; clientName: string }>(
      q,
      `select m.id, m.name, c.id as "clientId", c.name as "clientName"
       from public.matters m join public.clients c on c.id = m.client_id
       where m.id = $1 and m.workspace_id = $2 and m.deleted_at is null`,
      [id, viewer.firm.id],
    );
    return r ? { matter: { id: r.id, name: r.name }, client: { id: r.clientId, name: r.clientName } } : null;
  });
}

/** An event in the trash: what it was, when, and when it was deleted. */
export interface TrashEvent {
  id: string;
  kind: EventKind;
  title: string;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
  deletedAt: string;
  /** An occurrence deleted on its own: its series, and its key. */
  seriesId: string | null;
  occurrence: string | null;
}

/** How many the trash lists: plenty for 30 days of one person's deletions. */
export const TRASH_LIMIT = 200;

/**
 * The signed-in person's own events deleted in the last 30 days, and deadlines they're responsible or backup for, the
 * latest first: the ones a restore still takes. A deleted series is listed once, without the occurrences deleted on
 * their own before it (restoring it brings them back as they were).
 */
export async function deletedEvents(): Promise<TrashEvent[]> {
  return asViewer((q, viewer) =>
    rows<TrashEvent>(
      q,
      `select e.id, e.kind, e.title, e.all_day as "allDay",
              to_char(e.starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "startsAt",
              to_char(e.ends_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "endsAt",
              to_char(e.start_date, 'YYYY-MM-DD') as "startDate", to_char(e.end_date, 'YYYY-MM-DD') as "endDate",
              to_char(e.deleted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "deletedAt",
              e.series_id as "seriesId", e.occurrence
       from public.events e
       where e.workspace_id = $1 and (e.organizer_id = $2 or (e.kind = 'deadline' and $2 in (e.responsible_id, e.backup_id)))
         and e.deleted_at is not null and e.deleted_at > now() - interval '30 days'
         and (e.series_id is null or not exists (select 1 from public.events d where d.id = e.series_id and d.deleted_at is not null))
       order by e.deleted_at desc
       limit ${TRASH_LIMIT}`,
      [viewer.firm.id, viewer.id],
    ),
  );
}
