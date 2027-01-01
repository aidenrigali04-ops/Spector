import "server-only";
import {
  calendarGroup,
  defaultCalendarColor,
  defaultHours,
  defaultShown,
  isCalendarColor,
  occurrences,
  rangeFor,
  viewDays,
  zonedParts,
  type CalendarColor,
  type CalendarGroup,
  type CalendarId,
  type CalendarPrefs,
  type CalendarView,
  type DeadlineInputs,
  type GuestResponse,
  type ReviewState,
  type WorkingHours,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { asViewer, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { calendarPrefsOn } from "./preferences";
import { busyOccurrences, changesAround, exceptionKeys, firstKey, guestsAt, occurrenceAnswers, SERIES_FIRST, seriesOf, singleChangeKeys, type SingleChanges } from "./series";

/*
 * The days on screen as the calendar page shows them (a week, or any other view's), read as the signed-in person: row-level security decides which events
 * they may read, and busy_blocks gives the times of a shown colleague's events they may not, without a word of
 * what they are. Each event is drawn in one shown calendar's colour: Deadlines for a deadline, then yours (an event
 * you organize or are invited to), then its matter's, then its organizer's, then a shown guest's. A repeating event
 * (Slice 4b) is worked out into its occurrences in the week, each with its guests' answers to it; an occurrence
 * changed on its own is its own row.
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
  /** Slice 7a: counted from a trigger, or ticked; only a critical deadline is confirmed. */
  critical: boolean;
  jurisdiction: string | null;
  /** Where the trigger came from: "Proof of service, Dkt. 4". */
  triggerSource: string | null;
  /** A critical deadline's review; null for any other. */
  review: DeadlineReview | null;
}

/** A critical deadline's second check (Slice 7a), as public.deadline_review gives it, with names. */
export interface DeadlineReview {
  state: ReviewState;
  /** What confirmDeadline must be given back: the inputs this screen shows. */
  hash: string;
  inputs: DeadlineInputs;
  preparedBy: Named | null;
  /** The newest review that matched, on any inputs. */
  confirmed: { date: string; by: Named | null; at: string; basis: string; inputs: DeadlineInputs } | null;
  /** The newest review, when its date differed. */
  disagreed: { date: string; by: Named | null; at: string; basis: string } | null;
  /** How many members may confirm it. */
  confirmers: number;
  /** Whether the person looking may: an owner, admin or attorney who didn't prepare it. */
  mayConfirm: boolean;
}

interface ReviewColumn {
  state: ReviewState;
  hash: string;
  inputs: DeadlineInputs;
  preparedBy: string | null;
  confirmed: { date: string; by: string | null; at: string; basis: string; inputs: DeadlineInputs } | null;
  disagreed: { date: string; by: string | null; at: string; basis: string } | null;
  confirmers: number;
}

/** Who may confirm a deadline someone else prepared. */
export const CONFIRMING_ROLES: readonly string[] = ["owner", "admin", "attorney"];

/** The columns `deadlineOf` reads, from events `e`. */
export const DEADLINE_COLUMNS = `e.responsible_id as "responsibleId", e.backup_id as "backupId", e.rule, e.trigger_event as "triggerEvent",
  to_char(e.trigger_date, 'YYYY-MM-DD') as "triggerDate", e.count_days as "countDays",
  to_char(e.done_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "doneAt", e.done_by as "doneBy",
  e.critical, e.jurisdiction, e.trigger_source as "triggerSource",
  case when e.kind = 'deadline' and e.critical then public.deadline_review(e) end as review`;

export interface DeadlineColumns {
  responsibleId: string | null;
  backupId: string | null;
  rule: string | null;
  triggerEvent: string | null;
  triggerDate: string | null;
  countDays: number | null;
  doneAt: string | null;
  doneBy: string | null;
  critical: boolean;
  jurisdiction: string | null;
  triggerSource: string | null;
  review: ReviewColumn | null;
}

/** The deadline columns of a row, apart from the rest of it. */
export function splitDeadline<T extends DeadlineColumns>(r: T): [DeadlineColumns, Omit<T, keyof DeadlineColumns>] {
  const { responsibleId, backupId, rule, triggerEvent, triggerDate, countDays, doneAt, doneBy, critical, jurisdiction, triggerSource, review, ...rest } = r;
  return [{ responsibleId, backupId, rule, triggerEvent, triggerDate, countDays, doneAt, doneBy, critical, jurisdiction, triggerSource, review }, rest];
}

/**
 * A deadline's fields from its columns, with names from `nameOf`; null for every other kind. `viewer`, when given,
 * says whether they may confirm it.
 */
export function deadlineOf(kind: string, c: DeadlineColumns, nameOf: (id: string) => string, viewer?: { id: string; role: string }): DeadlineInfo | null {
  if (kind !== "deadline" || !c.responsibleId) return null;
  const named = (id: string): Named => ({ id, name: nameOf(id) });
  const r = c.review;
  const review: DeadlineReview | null = r
    ? {
        state: r.state,
        hash: r.hash,
        inputs: r.inputs,
        preparedBy: r.preparedBy ? named(r.preparedBy) : null,
        confirmed: r.confirmed ? { ...r.confirmed, by: r.confirmed.by ? named(r.confirmed.by) : null } : null,
        disagreed: r.disagreed ? { ...r.disagreed, by: r.disagreed.by ? named(r.disagreed.by) : null } : null,
        confirmers: r.confirmers,
        mayConfirm: viewer !== undefined && CONFIRMING_ROLES.includes(viewer.role) && r.preparedBy !== viewer.id,
      }
    : null;
  return {
    responsible: named(c.responsibleId),
    backup: c.backupId ? named(c.backupId) : null,
    rule: c.rule,
    triggerEvent: c.triggerEvent,
    triggerDate: c.triggerDate,
    countDays: c.countDays,
    done: c.doneAt && c.doneBy ? { at: c.doneAt, by: named(c.doneBy) } : null,
    critical: c.critical,
    jurisdiction: c.jurisdiction,
    triggerSource: c.triggerSource,
    review,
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
  /** The event the address names: on screen even when its calendar is hidden. */
  named?: true;
}

/** An event by its id; one occurrence of a series by the series' id and its key. */
export interface NamedEvent {
  id: string;
  at: string | null;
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

/** What's on the calendar over the days on screen: a week's, or any other view's. */
export interface CalendarWeek {
  /** The day asked for. */
  date: string;
  days: string[];
  /** The instants the days cover in the person's zone. */
  range: { from: string; to: string };
  /** The person's zone (their own, or the firm's): the days were read on it. */
  timeZone: string;
  now: string;
  /** The person's today. */
  today: string;
  /** What the days were read with (week start, zone) and the clock and second zone they're drawn with. */
  prefs: CalendarPrefs;
  events: WeekEvent[];
  busy: BusyBlock[];
  tasks: WeekTask[];
  /**
   * What there was more of than it reads, so some aren't here: events (MAX_EVENTS), tasks (MAX_TASKS) or colleagues'
   * busy times (MAX_BUSY), the first of them that ran over; false when nothing is missing.
   */
  cut: Cut;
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

type EventRow = Omit<WeekEvent, "calendar" | "organizer" | "deadline" | "guests" | "myResponse" | "repeat" | "firstOccurrence"> &
  DeadlineColumns & { organizerId: string; matterId: string | null; recurrence: string | null; seriesRule: string | null; seriesFirst: string | null };

type BusyRow = {
  member_id: string;
  all_day: boolean;
  starts_at: string | null;
  ends_at: string | null;
  start_date: string | null;
  end_date: string | null;
  time_zone: string;
  recurrence: string | null;
  skips: string[];
  attends: boolean;
  attending: Record<string, boolean> | null;
};

/** Events in the order the week draws them: all-day first, then by when, then by id. */
const drawOrder = (a: WeekEvent, b: WeekEvent) =>
  Number(b.allDay) - Number(a.allDay) ||
  (a.startsAt ?? "").localeCompare(b.startsAt ?? "") ||
  (a.startDate ?? "").localeCompare(b.startDate ?? "") ||
  a.id.localeCompare(b.id) ||
  (a.occurrence ?? "").localeCompare(b.occurrence ?? "");

/** The most events read at once. Past it the calendar says some are missing, rather than leaving them out quietly. */
const MAX_EVENTS = 2000;
/** The most tasks, and colleagues' busy times, read at once; past either the calendar says so too. */
const MAX_TASKS = 500;
const MAX_BUSY = 2000;
/** `busy_blocks` returns at most this many rows: a full answer may have left some out, so it counts as cut. */
const BUSY_ROWS = 2000;

export type Cut = false | "events" | "tasks" | "busy";

/** The person's own calendars: their events, their deadlines and their tasks. */
const OWN: ReadonlySet<CalendarId> = new Set<CalendarId>(["me", "deadlines", "tasks"]);

/**
 * The days a view shows around `date` (YYYY-MM-DD), from the calendars the person shows. A year marks its deadlines
 * and nothing else, so only they are read for it. An event the address names (a search result's, a reminder's) is
 * read whether or not its calendar is shown, when the person may open it. With `own`, it's their own calendars and no
 * others, whichever they show.
 */
export async function calendarWeek(date: string, view: CalendarView = "week", named: NamedEvent | null = null, own = false): Promise<CalendarWeek> {
  return asViewer(async (q, viewer) => {
    // The clock is read after the session: a page that reads it first can't be prerendered around it.
    const now = new Date();
    const prefs = await calendarPrefsOn(q, viewer);
    const { timeZone } = prefs;
    const days = viewDays(view, date, prefs.weekStart);
    const whole = view !== "year";
    const range = rangeFor(days, timeZone);
    const calendars = await listCalendars(q, viewer);
    const on = calendars.filter((c) => (own ? OWN.has(c.id) : c.shown));
    const shown = new Set(on.map((c) => c.id));
    const names = new Map(calendars.filter((c) => c.group === "firm").map((c) => [c.id.slice(7), c.name]));
    names.set(viewer.id, calendars[0]!.name);

    const shownMembers = on.filter((c) => c.group === "firm").map((c) => c.id.slice(7));
    const organizers = shown.has("me") ? [viewer.id, ...shownMembers] : shownMembers;
    const shownMatters = on.filter((c) => c.group === "matters").map((c) => c.id.slice(7));
    const deadlines = shown.has("deadlines");

    const [readRows, busyRows, taskRows, [hours]] = await Promise.all([
      organizers.length || shownMatters.length || deadlines || named
        ? rows<EventRow>(
            q,
            `select e.id, e.kind::text as kind, e.title, e.all_day as "allDay", e.starts_at as "startsAt", e.ends_at as "endsAt",
               e.start_date as "startDate", e.end_date as "endDate", e.time_zone as "timeZone", e.location, e.video_url as "videoUrl",
               e.description, e.court, e.judge, e.courtroom, e.deponent, e.court_reporter as "courtReporter", e.visibility,
               e.organizer_id as "organizerId", e.matter_id as "matterId", ${DEADLINE_COLUMNS},
               e.recurrence, e.series_id as "seriesId", e.occurrence, sp.recurrence as "seriesRule", ${SERIES_FIRST},
               case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
               case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
             from public.events e
             left join public.clients c on c.id = e.client_id
             left join public.matters m on m.id = e.matter_id
             left join public.events sp on sp.id = e.series_id
             where e.workspace_id = $1 and e.deleted_at is null
               -- An exception goes with its series to the trash.
               and (e.series_id is null or not exists (select 1 from public.events d where d.id = e.series_id and d.deleted_at is not null))
               and case
                 -- A series whose first occurrence starts before the week ends and whose last isn't over before it begins.
                 when e.recurrence is not null then
                   (case when e.all_day then e.start_date < $5::date else e.starts_at < $3 end)
                   and (e.repeats_until is null or case
                     when e.all_day then e.repeats_until + (e.end_date - e.start_date) > $4::date
                     else ((e.repeats_until + 1)::timestamp at time zone e.time_zone) + (e.ends_at - e.starts_at) > $2
                   end)
                 when e.all_day then e.start_date < $5::date and e.end_date > $4::date
                 else e.starts_at < $3 and e.ends_at > $2
               end
               -- A year marks its open deadlines alone.
               and ($10 or (e.kind = 'deadline' and e.done_at is null))
               and ((e.kind <> 'deadline' and e.organizer_id = any($6::uuid[]))
                 or exists (select 1 from public.event_guests g
                   where g.event_id = e.id and g.user_id = any($6::uuid[]) and (g.response <> 'no' or g.user_id = $9 or e.recurrence is not null))
                 or e.matter_id = any($7::uuid[])
                 or e.id = $11::uuid or (e.series_id = $11::uuid and e.occurrence = $12::text)
                 or ($8 and e.kind = 'deadline' and (e.organizer_id = $9 or e.responsible_id = $9 or e.backup_id = $9
                   or exists (select 1 from public.matter_team t where t.matter_id = e.matter_id and t.user_id = $9))))
             -- Open deadlines first: what's past the limit is left out, and a deadline must never be.
             order by (e.kind = 'deadline' and e.done_at is null) desc, e.all_day desc, e.starts_at, e.start_date, e.id
             limit ${MAX_EVENTS + 1}`,
            [viewer.firm.id, range.from, range.to, days[0], addDay(days.at(-1)!), organizers, shownMatters, deadlines, viewer.id, whole, named?.id ?? null, named?.at ?? null],
          )
        : Promise.resolve([] as EventRow[]),
      whole && shownMembers.length
        ? rows<BusyRow>(
            q,
            "select * from public.busy_blocks($1, $2::uuid[], $3, $4)",
            [viewer.firm.id, shownMembers, range.from, range.to],
          )
        : Promise.resolve([]),
      whole && shown.has("tasks")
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
             limit ${MAX_TASKS + 1}`,
            [viewer.firm.id, viewer.id, range.from, range.to],
          )
        : Promise.resolve([] as WeekTask[]),
      memberHours(q, viewer.firm.id, [viewer.id]),
    ]);
    const eventRows = readRows.slice(0, MAX_EVENTS);
    const seriesIds = eventRows.filter((e) => e.recurrence !== null).map((e) => e.id);
    const [guests, skipsOf, answersOf, changedOf] = await Promise.all([
      guestsOf(q, eventRows.map((e) => e.id)),
      exceptionKeys(q, viewer.firm.id, seriesIds),
      occurrenceAnswers(q, seriesIds),
      singleChangeKeys(q, viewer.firm.id, [...new Set([...seriesIds, ...eventRows.flatMap((e) => (e.seriesId ? [e.seriesId] : []))])]),
    ]);

    const calendarOf = (kind: EventKind, organizerId: string, matterId: string | null, invited: Guest[], mine: boolean): CalendarId => {
      if (kind === "deadline" && deadlines) return "deadlines";
      if (kind !== "deadline" && shown.has("me") && (organizerId === viewer.id || mine)) return "me";
      if (matterId && shown.has(`matter:${matterId}`)) return `matter:${matterId}`;
      if (shown.has(`member:${organizerId}`)) return `member:${organizerId}`;
      const guest = invited.find((g) => g.response !== "no" && shown.has(`member:${g.id}`));
      return `member:${guest?.id ?? organizerId}`;
    };
    const isNamed = (id: string, seriesId: string | null, key: string | null) =>
      named !== null && (named.at === null ? id === named.id : key === named.at && (id === named.id || seriesId === named.id));
    /** The calendar an event is on when none that's shown has it: the named one's, which may be hidden. */
    const ownCalendar = (kind: EventKind, organizerId: string, mine: boolean): CalendarId =>
      kind === "deadline" ? "deadlines" : organizerId === viewer.id || mine ? "me" : `member:${organizerId}`;
    const nameOf = (id: string) => names.get(id) ?? "Former member";
    // An occurrence is on the week as its series is, by its own answers: its organizer's or matter's calendar is
    // shown, or a shown person is invited and hasn't declined it (the person's own declined ones stay, struck through).
    const drawn = (organizerId: string, matterId: string | null, invited: Guest[]) =>
      organizers.includes(organizerId) ||
      (matterId !== null && shownMatters.includes(matterId)) ||
      invited.some((g) => organizers.includes(g.id) && (g.response !== "no" || g.id === viewer.id));
    const events: WeekEvent[] = eventRows.flatMap((r) => {
      const [columns, { organizerId, matterId, recurrence, seriesRule, seriesFirst, ...e }] = splitDeadline(r);
      const { responsibleId, backupId } = columns;
      const event = (
        invited: Guest[],
        when: Pick<WeekEvent, "startsAt" | "endsAt" | "startDate" | "endDate">,
        series: Pick<WeekEvent, "seriesId" | "occurrence" | "repeat" | "firstOccurrence">,
      ): WeekEvent => {
        const myResponse = invited.find((g) => g.id === viewer.id)?.response ?? null;
        const on = calendarOf(e.kind, organizerId, matterId, invited, myResponse !== null);
        const itsNamed = isNamed(e.id, series.seriesId, series.occurrence);
        const changes =
          series.seriesId && series.occurrence && mayChange(viewer.id, { kind: e.kind, organizerId, responsibleId, backupId })
            ? changesAround(changedOf.get(series.seriesId), series.occurrence)
            : null;
        return {
          ...e,
          ...when,
          ...series,
          ...(itsNamed ? { named: true } : {}),
          ...(changes ? { singleChanges: changes } : {}),
          calendar: itsNamed && !shown.has(on) ? ownCalendar(e.kind, organizerId, myResponse !== null) : on,
          organizer: { id: organizerId, name: nameOf(organizerId) },
          deadline: deadlineOf(e.kind, columns, nameOf, viewer),
          guests: invited,
          myResponse,
        };
      };
      const invited = guests.get(e.id) ?? [];
      if (recurrence === null) {
        const when = { startsAt: iso(e.startsAt), endsAt: iso(e.endsAt), startDate: e.startDate, endDate: e.endDate };
        const series = { seriesId: e.seriesId, occurrence: e.occurrence, repeat: e.seriesId ? seriesRule : null, firstOccurrence: e.seriesId !== null && e.occurrence === seriesFirst };
        return [event(invited, when, series)];
      }
      const s = seriesOf({ ...e, recurrence });
      if (!s) return [];
      const first = firstKey(e);
      return occurrences(s, { from: range.from, to: range.to, timeZone }, skipsOf.get(e.id)).flatMap(({ key, ...when }) => {
        const theirs = guestsAt(invited, answersOf.get(e.id), key);
        return drawn(organizerId, matterId, theirs) || isNamed(e.id, e.id, key) ? [event(theirs, when, { seriesId: e.id, occurrence: key, repeat: recurrence, firstOccurrence: key === first })] : [];
      });
    });
    events.sort(drawOrder);
    const allBusy: BusyBlock[] = busyRows.flatMap((b) =>
      busyOccurrences(b, { from: range.from, to: range.to, timeZone }).map((o) => ({
        calendar: `member:${b.member_id}` as CalendarId,
        who: { id: b.member_id, name: names.get(b.member_id) ?? "Former member" },
        allDay: b.all_day,
        ...o,
      })),
    ).map((b, i) => ({ key: `${b.who.id}:${b.startsAt ?? b.startDate}:${i}`, ...b }));
    // A repeating busy time is one row with many times: they're counted as drawn.
    const busy = allBusy.slice(0, MAX_BUSY);
    const tasks = taskRows.slice(0, MAX_TASKS).map((t) => ({ ...t, dueAt: iso(t.dueAt)! }));
    const cut: Cut = readRows.length > MAX_EVENTS ? "events" : taskRows.length > MAX_TASKS ? "tasks" : busyRows.length >= BUSY_ROWS || allBusy.length > MAX_BUSY ? "busy" : false;
    const kept = hours ?? defaultHours(timeZone);
    const mine: WorkingHours = { timeZone: kept.timeZone, days: kept.days, start: kept.start, end: kept.end };
    return { date, days, range, timeZone, now: now.toISOString(), today: zonedParts(now, timeZone).date, events, busy, tasks, cut, calendars, hours: mine, prefs };
  });
}

const addDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
