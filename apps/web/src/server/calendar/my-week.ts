import "server-only";
import { goingTo, isPrepared, myWeek, notOver, ownDeadline, PREPARE_EVENTS, rangeFor, whichOne, zonedParts, type AiRecord, type AiRecordKind, type EventAhead, type MyDeadline, type MyTask, type MyWeek, type ReviewState } from "@spector/core";
import type { SpectorDb } from "@spector/db";
import type { Member } from "@/lib/member";
import { clientMeantWhoDeclinedAi, clientsWhoDeclinedAi } from "@/server/ai/consent";
import { asViewer, rows } from "@/server/sql";
import { eventRecord, eventSays } from "./prep";
import { calendarWeek, type Named, type WeekEvent } from "./week";

/*
 * My week (Calendar's AI, part 6): the signed-in person's own deadlines, meetings and tasks over a week, whichever
 * calendars they show, and what of their own is still open from before it. What of it needs a look is worked out in
 * packages/core/src/calendar/my-week.ts. For What needs preparing, it's also here that the events ahead are picked and
 * told as records. Nothing here calls a model.
 */

/** The most that's read of what's late, of deadlines and of tasks. */
const LATE_MAX = 50;

export interface OwnWeek {
  week: MyWeek;
  /** What's ahead in it that someone prepares for, and is on a client or a matter, the soonest first: one of each series. */
  ahead: WeekEvent[];
  /** The clock the person's calendar is on. */
  timeZone: string;
}

export async function ownWeek(date: string): Promise<OwnWeek> {
  const read = await calendarWeek(date, "week", null, true);
  const { days, today, timeZone, hours, events, range } = read;
  const now = new Date(read.now);
  // What's late belongs to the week that has today in it. In any other, it's what's on that week.
  const { me, late } = await asViewer(async (q, viewer) => {
    if (!days.includes(today)) return { me: viewer.id, late: null };
    const [deadlines, tasks] = await Promise.all([
      rows<{ id: string; title: string; allDay: boolean; startsAt: string | null; startDate: string | null; responsibleId: string; backupId: string | null; state: ReviewState | null; client: Named | null; matter: Named | null }>(
        q,
        `select e.id, e.title, e.all_day as "allDay", e.starts_at as "startsAt", to_char(e.start_date, 'YYYY-MM-DD') as "startDate",
                e.responsible_id as "responsibleId", e.backup_id as "backupId",
                case when e.critical then public.deadline_review(e) ->> 'state' end as state,
                case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
                case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
         from public.events e
         left join public.clients c on c.id = e.client_id
         left join public.matters m on m.id = e.matter_id
         where e.workspace_id = $1 and e.kind = 'deadline' and e.deleted_at is null and e.done_at is null and e.recurrence is null
           and (e.responsible_id = $2 or e.backup_id = $2)
           and case when e.all_day then e.start_date < $3::date else e.starts_at < $4 end
         order by coalesce(e.start_date::timestamptz, e.starts_at) desc, e.id limit ${LATE_MAX + 1}`,
        [viewer.firm.id, viewer.id, days[0], range.from],
      ),
      rows<{ id: string; title: string; dueAt: string; client: Named | null; matter: Named | null }>(
        q,
        `select t.id, t.title, t.due_at as "dueAt",
                case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
                case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
         from public.tasks t
         left join public.clients c on c.id = t.client_id
         left join public.matters m on m.id = t.matter_id
         where t.workspace_id = $1 and t.assignee_id = $2 and t.deleted_at is null and t.completed_at is null and t.due_at < $3
         order by t.due_at desc, t.id limit ${LATE_MAX + 1}`,
        [viewer.firm.id, viewer.id, range.from],
      ),
    ]);
    return { me: viewer.id, late: { deadlines, tasks } };
  });
  const lateDeadlines = (late?.deadlines ?? []).slice(0, LATE_MAX).flatMap(({ responsibleId, backupId, state, ...d }): MyDeadline[] => {
    const own = ownDeadline(
      { ...d, kind: "deadline", endsAt: null, endDate: null, startsAt: d.startsAt && new Date(d.startsAt).toISOString(), seriesId: null, occurrence: null, organizer: { id: responsibleId }, myResponse: null, deadline: { responsible: { id: responsibleId }, backup: backupId ? { id: backupId } : null, done: null, review: state && { state } } },
      me,
      today,
      timeZone,
    );
    return own ? [own] : [];
  });
  const task = ({ id, title, dueAt, client, matter }: Omit<MyTask, "overdue">) => ({ id, title, dueAt: new Date(dueAt).toISOString(), client, matter });
  return {
    week: myWeek({
      events,
      tasks: [...(late?.tasks ?? []).slice(0, LATE_MAX), ...read.tasks.filter((t) => !t.done)].map(task),
      late: lateDeadlines,
      days,
      hours,
      me,
      now,
      timeZone,
      cut: read.cut !== false || [late?.deadlines, late?.tasks].some((l) => l && l.length > LATE_MAX),
    }),
    ahead: events
      .filter((e) => isPrepared(e.kind) && (e.matter || e.client) && goingTo(e, me) && notOver(e, now, today))
      .toSorted((a, b) => startOf(a, timeZone) - startOf(b, timeZone))
      .filter((e, i, all) => !e.seriesId || all.findIndex((x) => x.seriesId === e.seriesId) === i),
    timeZone,
  };
}

/** When it starts: an all-day one with its day. */
const startOf = (e: WeekEvent, timeZone: string): number => Date.parse(e.startsAt ?? rangeFor([e.startDate!], timeZone).from);

/** An event ahead, as the panel and the answer name it. */
export const eventAhead = (e: WeekEvent, timeZone: string): EventAhead => ({ id: e.id, at: whichOne(e), title: e.title, day: e.allDay ? e.startDate! : zonedParts(new Date(e.startsAt!), timeZone).date });

/** What's read to say what's still open before them: what's to be done, got, kept or answered, and what else is coming up. */
export const WEEK_KINDS: readonly AiRecordKind[] = ["event", "task", "waiting", "promise", "offer"];
/** The most of an event's notes that's read. The prep brief of one event reads them all. */
const NOTES_MAX = 1_200;

export interface WeekToPrepare {
  events: { event: EventAhead; record: AiRecord & Required<Pick<AiRecord, "filed">>; scope: { matterId: string } | { clientId: string }; clientId: string }[];
  /** What wasn't read, in sentences for the person. */
  notRead: string[];
}

/**
 * The events ahead to say what's open before, as the person asking sees them. One of a client who declined AI use, or that
 * names one, is left out and said. Of more than are read at once, hearings and depositions go first, then the soonest.
 */
export async function weekToPrepare(db: SpectorDb, member: Pick<Member, "userId" | "firmId">, { ahead, timeZone: own }: Pick<OwnWeek, "ahead" | "timeZone">): Promise<WeekToPrepare> {
  const { zone, matters } = await asViewer(async (q, viewer) => ({
    zone: viewer.firm.timezone,
    matters: await rows<{ id: string; clientId: string; client: string; number: string | null }>(
      q,
      `select m.id::text as id, m.client_id::text as "clientId", c.name as client, m.number from public.matters m join public.clients c on c.id = m.client_id where m.id = any($1::uuid[])`,
      [ahead.flatMap((e) => (e.matter ? [e.matter.id] : []))],
    ),
  }));
  const notRead: string[] = [];
  const filed = ahead.flatMap((event) => {
    const matter = event.matter ? matters.find((m) => m.id === event.matter!.id) : null;
    // Its matter or its client went to the trash as this was read.
    const client = matter ? { id: matter.clientId, name: matter.client } : event.matter ? null : event.client;
    return client ? [{ event, matter: matter ?? null, client }] : [];
  });
  const declined = await clientsWhoDeclinedAi(db, member.firmId, filed.map((f) => f.client.id));
  for (const name of new Set(filed.filter((f) => declined.has(f.client.id)).map((f) => f.client.name))) notRead.push(`${name} declined AI use, so Spector didn't read what's on for them.`);
  const mayRead: typeof filed = [];
  for (const f of filed.filter((x) => !declined.has(x.client.id))) {
    // Its title and notes are typed freely, and may be about somebody else's client too, by the name people say.
    const named = await clientMeantWhoDeclinedAi(db, member, eventSays(f.event));
    if (named) notRead.push(`“${f.event.title}” names ${named}, a client who declined AI use, so Spector didn't read it.`);
    else mayRead.push(f);
  }
  const court = (f: (typeof filed)[number]) => (f.event.kind === "hearing" || f.event.kind === "deposition" ? 0 : 1);
  const picked = new Set(mayRead.toSorted((a, b) => court(a) - court(b)).slice(0, PREPARE_EVENTS));
  const over = mayRead.filter((f) => !picked.has(f));
  if (over.length) notRead.push(`Spector reads for ${PREPARE_EVENTS} events at once, so it didn't look at ${over.map((f) => `“${f.event.title}”`).join(", ")}.`);
  const long: string[] = [];
  const events = mayRead.flatMap((f) => {
    if (!picked.has(f)) return [];
    const { event, matter, client } = f;
    const all = event.description?.trim() ?? "";
    const notes = all.length > NOTES_MAX ? `${all.slice(0, NOTES_MAX).replace(/\s+\S*$/, "")} …` : all;
    if (notes !== all) long.push(`“${event.title}”`);
    const record = { ...eventRecord(event, { timeZone: zone, own, number: matter?.number ?? null, notes }), filed: { clientId: client.id, matterId: matter?.id ?? null } };
    return [{ event: eventAhead(event, own), record, scope: matter ? { matterId: matter.id } : { clientId: client.id }, clientId: client.id }];
  });
  if (long.length) notRead.push(`Long notes were read only in their first part: ${long.join(", ")}.`);
  return { events, notRead };
}
