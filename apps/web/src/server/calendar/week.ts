import "server-only";
import {
  CALENDAR_WEEK_START,
  calendarGroup,
  defaultCalendarColor,
  defaultHours,
  defaultShown,
  isCalendarColor,
  rangeFor,
  weekDays,
  zonedParts,
  type CalendarColor,
  type CalendarGroup,
  type CalendarId,
  type GuestResponse,
  type WorkingHours,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * The week as the calendar page shows it, read as the signed-in person: row-level security decides which events
 * they may read, and busy_blocks gives the times of a shown colleague's events they may not, without a word of
 * what they are. Each event is drawn in one shown calendar's colour: Deadlines for a deadline, then yours (an event
 * you organize or are invited to), then its matter's, then its organizer's, then a shown guest's.
 */

export type EventKind = "meeting" | "hearing" | "deposition" | "deadline" | "consultation" | "out_of_office";

export interface Named {
  id: string;
  name: string;
}

/** A deadline's own fields (Slice 3): who answers for it, what it comes from, and whether it's done. */
export interface DeadlineInfo {
  responsible: Named;
  backup: Named | null;
  rule: string | null;
  triggerEvent: string | null;
  /** YYYY-MM-DD. */
  triggerDate: string | null;
  /** Calendar days from the trigger, when it was counted. */
  countDays: number | null;
  done: { at: string; by: Named } | null;
}

/** The columns `deadlineOf` reads, from events `e`. */
export const DEADLINE_COLUMNS = `e.responsible_id as "responsibleId", e.backup_id as "backupId", e.rule, e.trigger_event as "triggerEvent",
  to_char(e.trigger_date, 'YYYY-MM-DD') as "triggerDate", e.count_days as "countDays",
  to_char(e.done_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "doneAt", e.done_by as "doneBy"`;

export interface DeadlineColumns {
  responsibleId: string | null;
  backupId: string | null;
  rule: string | null;
  triggerEvent: string | null;
  triggerDate: string | null;
  countDays: number | null;
  doneAt: string | null;
  doneBy: string | null;
}

/** A deadline's fields from its columns, with names from `nameOf`; null for every other kind. */
export function deadlineOf(kind: string, c: DeadlineColumns, nameOf: (id: string) => string): DeadlineInfo | null {
  if (kind !== "deadline" || !c.responsibleId) return null;
  const named = (id: string): Named => ({ id, name: nameOf(id) });
  return {
    responsible: named(c.responsibleId),
    backup: c.backupId ? named(c.backupId) : null,
    rule: c.rule,
    triggerEvent: c.triggerEvent,
    triggerDate: c.triggerDate,
    countDays: c.countDays,
    done: c.doneAt && c.doneBy ? { at: c.doneAt, by: named(c.doneBy) } : null,
  };
}

/** An event's guest (Slice 4a): their answer, and the note they left with it. */
export interface Guest extends Named {
  response: GuestResponse;
  note: string | null;
}

/** The guests of each of these events, by event, in name order. Row-level security keeps it to events the person reads. */
export async function guestsOf(q: Queryable, eventIds: string[]): Promise<Map<string, Guest[]>> {
  const byEvent = new Map<string, Guest[]>();
  if (eventIds.length === 0) return byEvent;
  const listed = await rows<Guest & { eventId: string }>(
    q,
    `select g.event_id as "eventId", g.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name, g.response, g.note
     from public.event_guests g left join public.profiles p on p.id = g.user_id
     where g.event_id = any($1::uuid[])
     order by name, g.user_id`,
    [eventIds],
  );
  for (const { eventId, ...guest } of listed) byEvent.set(eventId, [...(byEvent.get(eventId) ?? []), guest]);
  return byEvent;
}

/** Firm members' working hours, by name, with the defaults filled in: in the order asked, leaving out anyone not in the firm. */
export async function memberHours(q: Queryable, firmId: string, ids: string[]): Promise<(WorkingHours & Named)[]> {
  if (ids.length === 0) return [];
  const listed = await rows<WorkingHours & Named>(
    q,
    `select h.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name, h.time_zone as "timeZone",
            h.work_days::int[] as days, to_char(h.work_start, 'HH24:MI') as start, to_char(h.work_end, 'HH24:MI') as "end"
     from public.member_hours($1, $2::uuid[]) h left join public.profiles p on p.id = h.user_id`,
    [firmId, ids],
  );
  const byId = new Map(listed.map((h) => [h.id, h]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Whether a person may change an event: its organizer, or a deadline's responsible or backup attorney. */
export function mayChange(viewerId: string, e: { kind: string; organizerId: string; responsibleId: string | null; backupId: string | null }): boolean {
  return e.organizerId === viewerId || (e.kind === "deadline" && (e.responsibleId === viewerId || e.backupId === viewerId));
}

export interface CalendarEntry {
  id: CalendarId;
  group: CalendarGroup;
  name: string;
  shown: boolean;
  color: CalendarColor;
}

export interface WeekEvent {
  id: string;
  /** The shown calendar it's drawn in. */
  calendar: CalendarId;
  kind: EventKind;
  title: string;
  allDay: boolean;
  /** ISO instants for a timed event; null for an all-day one. */
  startsAt: string | null;
  endsAt: string | null;
  /** YYYY-MM-DD for an all-day event, the end exclusive; null for a timed one. */
  startDate: string | null;
  endDate: string | null;
  /** The zone it was set in. */
  timeZone: string;
  location: string | null;
  videoUrl: string | null;
  description: string | null;
  court: string | null;
  judge: string | null;
  courtroom: string | null;
  deponent: string | null;
  courtReporter: string | null;
  visibility: "default" | "private";
  client: Named | null;
  matter: Named | null;
  organizer: Named;
  deadline: DeadlineInfo | null;
  guests: Guest[];
  /** The person's own answer, when they're a guest. */
  myResponse: GuestResponse | null;
}

/** A shown colleague's event the person may not read: when, and whose. Never what. */
export interface BusyBlock {
  key: string;
  calendar: CalendarId;
  who: Named;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
}

export interface WeekTask {
  id: string;
  title: string;
  dueAt: string;
  done: boolean;
  client: Named | null;
  matter: Named | null;
}

export interface CalendarWeek {
  /** The day asked for. */
  date: string;
  days: string[];
  /** The instants the week covers in the firm's zone. */
  range: { from: string; to: string };
  timeZone: string;
  now: string;
  /** The firm's today. */
  today: string;
  events: WeekEvent[];
  busy: BusyBlock[];
  tasks: WeekTask[];
  calendars: CalendarEntry[];
  /** The person's working hours. */
  hours: WorkingHours;
}

const iso = (at: string | null) => (at === null ? null : new Date(at).toISOString());

/**
 * The person's calendar list: theirs, Deadlines and Tasks; every colleague by name; then the matters they added
 * and may still read. What they changed (shown, colour) is kept in calendar_list; the rest is the defaults.
 */
export async function listCalendars(q: Queryable, viewer: Pick<Viewer, "id" | "firm">): Promise<CalendarEntry[]> {
  const [members, saved] = await Promise.all([
    rows<Named>(
      q,
      `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as name
       from public.workspace_members m left join public.profiles p on p.id = m.user_id
       where m.workspace_id = $1`,
      [viewer.firm.id],
    ),
    rows<{ calendar: CalendarId; shown: boolean; color: string | null; position: number }>(
      q,
      "select calendar, shown, color, position from public.calendar_list where workspace_id = $1 order by position, calendar",
      [viewer.firm.id],
    ),
  ]);
  const savedBy = new Map(saved.map((s) => [s.calendar, s]));
  const matterIds = saved.filter((s) => s.calendar.startsWith("matter:")).map((s) => s.calendar.slice(7));
  const matters = matterIds.length
    ? await rows<Named>(q, "select id, name from public.matters where id = any($1::uuid[]) and workspace_id = $2 and deleted_at is null", [matterIds, viewer.firm.id])
    : [];
  const matterName = new Map(matters.map((m) => [m.id, m.name]));
  const me = members.find((m) => m.id === viewer.id);

  const entry = (id: CalendarId, name: string, index: number): CalendarEntry => {
    const s = savedBy.get(id);
    return {
      id,
      group: calendarGroup(id),
      name,
      shown: s?.shown ?? defaultShown(id),
      color: isCalendarColor(s?.color) ? s.color : defaultCalendarColor(id, index),
    };
  };
  const colleagues = members.filter((m) => m.id !== viewer.id).sort((a, b) => a.name.localeCompare(b.name));
  const added = matterIds.filter((id) => matterName.has(id));
  return [
    entry("me", me?.name ?? "Me", 0),
    entry("deadlines", "Deadlines", 0),
    entry("tasks", "Tasks", 0),
    ...colleagues.map((m, i) => entry(`member:${m.id}`, m.name, i)),
    ...added.map((id, i) => entry(`matter:${id}`, matterName.get(id)!, i)),
  ];
}

type EventRow = Omit<WeekEvent, "calendar" | "organizer" | "deadline" | "guests" | "myResponse"> &
  DeadlineColumns & { organizerId: string; matterId: string | null };

/** The week holding `date` (YYYY-MM-DD), from the calendars the person shows. */
export async function calendarWeek(date: string): Promise<CalendarWeek> {
  return asViewer(async (q, viewer) => {
    // The clock is read after the session: a page that reads it first can't be prerendered around it.
    const now = new Date();
    const timeZone = viewer.firm.timezone;
    const days = weekDays(date, CALENDAR_WEEK_START);
    const range = rangeFor(days, timeZone);
    const calendars = await listCalendars(q, viewer);
    const shown = new Set(calendars.filter((c) => c.shown).map((c) => c.id));
    const names = new Map(calendars.filter((c) => c.group === "firm").map((c) => [c.id.slice(7), c.name]));
    names.set(viewer.id, calendars[0]!.name);

    const shownMembers = calendars.filter((c) => c.shown && c.group === "firm").map((c) => c.id.slice(7));
    const organizers = shown.has("me") ? [viewer.id, ...shownMembers] : shownMembers;
    const shownMatters = calendars.filter((c) => c.shown && c.group === "matters").map((c) => c.id.slice(7));
    const deadlines = shown.has("deadlines");

    const [eventRows, busyRows, taskRows, [hours]] = await Promise.all([
      organizers.length || shownMatters.length || deadlines
        ? rows<EventRow>(
            q,
            `select e.id, e.kind::text as kind, e.title, e.all_day as "allDay", e.starts_at as "startsAt", e.ends_at as "endsAt",
               e.start_date as "startDate", e.end_date as "endDate", e.time_zone as "timeZone", e.location, e.video_url as "videoUrl",
               e.description, e.court, e.judge, e.courtroom, e.deponent, e.court_reporter as "courtReporter", e.visibility,
               e.organizer_id as "organizerId", e.matter_id as "matterId", ${DEADLINE_COLUMNS},
               case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
               case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
             from public.events e
             left join public.clients c on c.id = e.client_id
             left join public.matters m on m.id = e.matter_id
             where e.workspace_id = $1 and e.deleted_at is null
               and ((not e.all_day and e.starts_at < $3 and e.ends_at > $2)
                 or (e.all_day and e.start_date < $5::date and e.end_date > $4::date))
               and ((e.kind <> 'deadline' and e.organizer_id = any($6::uuid[]))
                 or exists (select 1 from public.event_guests g
                   where g.event_id = e.id and g.user_id = any($6::uuid[]) and (g.response <> 'no' or g.user_id = $9))
                 or e.matter_id = any($7::uuid[])
                 or ($8 and e.kind = 'deadline' and (e.organizer_id = $9 or e.responsible_id = $9 or e.backup_id = $9
                   or exists (select 1 from public.matter_team t where t.matter_id = e.matter_id and t.user_id = $9))))
             order by e.all_day desc, e.starts_at, e.start_date, e.id
             limit 2000`,
            [viewer.firm.id, range.from, range.to, days[0], addDay(days.at(-1)!), organizers, shownMatters, deadlines, viewer.id],
          )
        : Promise.resolve([] as EventRow[]),
      shownMembers.length
        ? rows<{ member_id: string; all_day: boolean; starts_at: string | null; ends_at: string | null; start_date: string | null; end_date: string | null }>(
            q,
            "select * from public.busy_blocks($1, $2::uuid[], $3, $4)",
            [viewer.firm.id, shownMembers, range.from, range.to],
          )
        : Promise.resolve([]),
      shown.has("tasks")
        ? rows<WeekTask>(
            q,
            `select t.id, t.title, t.due_at as "dueAt", t.completed_at is not null as done,
               case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
               case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
             from public.tasks t
             left join public.clients c on c.id = t.client_id
             left join public.matters m on m.id = t.matter_id
             where t.workspace_id = $1 and t.assignee_id = $2 and t.deleted_at is null and t.due_at >= $3 and t.due_at < $4
             order by t.due_at, t.title
             limit 500`,
            [viewer.firm.id, viewer.id, range.from, range.to],
          )
        : Promise.resolve([] as WeekTask[]),
      memberHours(q, viewer.firm.id, [viewer.id]),
    ]);
    const guests = await guestsOf(q, eventRows.map((e) => e.id));

    const calendarOf = (kind: EventKind, organizerId: string, matterId: string | null, invited: Guest[], mine: boolean): CalendarId => {
      if (kind === "deadline" && deadlines) return "deadlines";
      if (kind !== "deadline" && shown.has("me") && (organizerId === viewer.id || mine)) return "me";
      if (matterId && shown.has(`matter:${matterId}`)) return `matter:${matterId}`;
      if (shown.has(`member:${organizerId}`)) return `member:${organizerId}`;
      const guest = invited.find((g) => g.response !== "no" && shown.has(`member:${g.id}`));
      return `member:${guest?.id ?? organizerId}`;
    };
    const nameOf = (id: string) => names.get(id) ?? "Former member";
    const events: WeekEvent[] = eventRows.map((r) => {
      const { organizerId, matterId, responsibleId, backupId, rule, triggerEvent, triggerDate, countDays, doneAt, doneBy, ...e } = r;
      const invited = guests.get(e.id) ?? [];
      const myResponse = invited.find((g) => g.id === viewer.id)?.response ?? null;
      return {
        ...e,
        calendar: calendarOf(e.kind, organizerId, matterId, invited, myResponse !== null),
        startsAt: iso(e.startsAt),
        endsAt: iso(e.endsAt),
        organizer: { id: organizerId, name: nameOf(organizerId) },
        deadline: deadlineOf(e.kind, { responsibleId, backupId, rule, triggerEvent, triggerDate, countDays, doneAt, doneBy }, nameOf),
        guests: invited,
        myResponse,
      };
    });
    const busy: BusyBlock[] = busyRows.map((b, i) => ({
      key: `${b.member_id}:${b.starts_at ?? b.start_date}:${i}`,
      calendar: `member:${b.member_id}`,
      who: { id: b.member_id, name: names.get(b.member_id) ?? "Former member" },
      allDay: b.all_day,
      startsAt: iso(b.starts_at),
      endsAt: iso(b.ends_at),
      startDate: b.start_date,
      endDate: b.end_date,
    }));
    const tasks = taskRows.map((t) => ({ ...t, dueAt: iso(t.dueAt)! }));
    const own = hours ?? defaultHours(timeZone);
    const mine: WorkingHours = { timeZone: own.timeZone, days: own.days, start: own.start, end: own.end };
    return { date, days, range, timeZone, now: now.toISOString(), today: zonedParts(now, timeZone).date, events, busy, tasks, calendars, hours: mine };
  });
}

const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
