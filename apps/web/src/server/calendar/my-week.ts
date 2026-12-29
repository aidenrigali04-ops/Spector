import "server-only";
import { isPrepared, myWeek, notOver, ownDeadline, zonedParts, goingTo, type MyDeadline, type MyTask, type MyWeek } from "@spector/core";
import { asViewer, rows } from "@/server/sql";
import { calendarWeek, type Named, type WeekEvent } from "./week";

/*
 * My week (Calendar's AI, part 6): the signed-in person's own deadlines, meetings and tasks over a week, whichever
 * calendars they show, and what of their own is still open from before it. What of it needs a look is worked out in
 * packages/core/src/calendar/my-week.ts. Nothing here calls a model.
 */

/** The most that's read of what's late, of deadlines and of tasks. */
const LATE_MAX = 50;

export interface OwnWeek {
  week: MyWeek;
  /** What's ahead in it that someone prepares for, and is on a client or a matter. */
  ahead: WeekEvent[];
}

export async function ownWeek(date: string): Promise<OwnWeek> {
  const read = await calendarWeek(date, "week", null, true);
  const { days, today, timeZone, hours, events, range } = read;
  const now = new Date(read.now);
  // What's late belongs to the week that has today in it. In any other, it's what's on that week.
  const { me, late } = await asViewer(async (q, viewer) => {
    if (!days.includes(today)) return { me: viewer.id, late: null };
    const [deadlines, tasks] = await Promise.all([
      rows<{ id: string; title: string; allDay: boolean; startsAt: string | null; startDate: string | null; responsibleId: string; backupId: string | null; client: Named | null; matter: Named | null }>(
        q,
        `select e.id, e.title, e.all_day as "allDay", e.starts_at as "startsAt", to_char(e.start_date, 'YYYY-MM-DD') as "startDate",
                e.responsible_id as "responsibleId", e.backup_id as "backupId",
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
  const lateDeadlines = (late?.deadlines ?? []).slice(0, LATE_MAX).flatMap(({ responsibleId, backupId, ...d }): MyDeadline[] => {
    const own = ownDeadline(
      { ...d, kind: "deadline", endsAt: null, startsAt: d.startsAt && new Date(d.startsAt).toISOString(), occurrence: null, organizer: { id: responsibleId }, myResponse: null, deadline: { responsible: { id: responsibleId }, backup: backupId ? { id: backupId } : null, done: null } },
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
    ahead: events.filter((e) => isPrepared(e.kind) && (e.matter || e.client) && goingTo(e, me) && notOver(e, now, zonedParts(now, timeZone).date)),
  };
}
