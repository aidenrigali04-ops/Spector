import "server-only";
import {
  activityWords,
  addDays,
  agreementWords,
  dayKey,
  dayThings,
  documentWords,
  eventWhat,
  eventWords,
  occurrences,
  zonedTime,
  type DayDone,
  type DayKind,
  type DayTime,
} from "@spector/core";
import { howItHappened, minutesLong, timeNarrative, type Attendance, type MeetingMedium } from "@spector/core/meetings";
import type { Queryable } from "@spector/db";
import { matterLabel, type TimeMatter } from "@/lib/billing-time";
import { guestsOf } from "@/server/calendar/week";
import { exceptionKeys, guestsAt, occurrenceAnswers, seriesOf } from "@/server/calendar/series";
import { row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import { billingTodayOn, recordsTimeOn, timeMattersOn } from "./time";

/*
 * What a person did on their matters on a day, for their time (M5, Slice 6c), less what they've logged. No model reads
 * any of it. Everything is read as the person asking, so a matter, a private event or a document they can't open isn't
 * there, and only on matters they can record time on. An entry is read by everyone who sees the matter's time, and later
 * by the client, so the words for a private event, or a meeting made from one, name nobody.
 */

/** The live database learns what an entry was logged from a few minutes after the code does. */
export async function hasDayTimeOn(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regprocedure('private.time_from_ok(text, uuid, uuid, uuid)') is not null as "on"`))?.on === true;
}

/** As many of each kind as one day is read for. */
const MOST = 50;

interface Between {
  firmId: string;
  me: string;
  matters: string[];
  /** The day's start and end on the firm's clock, and its now. */
  from: string;
  to: string;
  now: string;
  day: string;
  timeZone: string;
}

const params = (b: Between) => [b.firmId, b.me, b.matters, b.from, b.to];
const iso = (at: string) => new Date(at).toISOString();
/** How long it was, when its times say so: not one put down for whole days. */
const lengthOf = (startsAt: string, endsAt: string, wholeDays = false) => (wholeDays ? null : minutesLong(startsAt, endsAt));

/** Which occurrence of which event a meeting was made from. */
const eventKey = (id: string, occurrence: string | null) => `${id} ${occurrence ?? ""}`;

async function meetingsOn(q: Queryable, b: Between): Promise<{ done: DayDone[]; ofEvents: Set<string>; eventOf: Map<string, string> }> {
  const all = await rows<{
    id: string;
    title: string;
    matterId: string;
    startsAt: string;
    endsAt: string;
    wholeDays: boolean;
    state: string;
    organizer: boolean;
    medium: MeetingMedium | null;
    eventId: string | null;
    occurrence: string | null;
    videoUrl: string | null;
    location: string | null;
    hidden: boolean | null;
    people: { userId: string | null; name: string; attendance: Attendance }[] | null;
  }>(
    q,
    `select s.id::text as id, s.title, s.matter_id::text as "matterId", s.starts_at as "startsAt", s.ends_at as "endsAt",
            (s.starts_at at time zone s.time_zone)::time = '00:00' and (s.ends_at at time zone s.time_zone)::time = '00:00' as "wholeDays",
            s.state, s.organizer_id = $2 as organizer, s.medium, s.event_id::text as "eventId", s.occurrence, ev.video_url as "videoUrl", ev.location, ev.visibility = 'private' as hidden,
            (select json_agg(json_build_object('userId', mp.user_id, 'name', coalesce(mp.guest_name, nullif(p.display_name, ''), p.email, 'Former member'), 'attendance', mp.attendance)
                             order by mp.added_at, mp.id)
             from public.meeting_participants mp left join public.profiles p on p.id = mp.user_id where mp.session_id = s.id) as people
     from public.meeting_sessions s left join public.events ev on ev.id = s.event_id
     where s.workspace_id = $1 and s.matter_id = any($3::uuid[]) and s.starts_at >= $4 and s.starts_at < $5
     order by s.starts_at, s.id limit ${MOST * 2}`,
    params(b),
  );
  const mine = all.filter((m) => {
    const me = m.people?.find((p) => p.userId === b.me);
    return m.state !== "canceled" && iso(m.endsAt) <= b.now && (me ? me.attendance !== "absent" : m.organizer);
  });
  return {
    done: mine.slice(0, MOST).map((m) => {
      const how = howItHappened(m);
      return {
        kind: "meeting",
        id: m.id,
        matterId: m.matterId,
        what: how === "Phone" ? "Phone meeting" : "Meeting",
        title: m.title,
        href: `/meetings/${m.id}`,
        from: iso(m.startsAt),
        to: iso(m.endsAt),
        length: lengthOf(m.startsAt, m.endsAt, m.wholeDays),
        words: timeNarrative(how, m.hidden ? [] : (m.people ?? []), b.me),
      };
    }),
    // An event with a meeting made from it is the meeting, whether or not they were there.
    ofEvents: new Set(all.flatMap((m) => (m.eventId ? [eventKey(m.eventId, m.occurrence)] : []))),
    eventOf: new Map(mine.flatMap((m) => (m.eventId ? [[m.id, m.eventId] as const] : []))),
  };
}

async function eventsOn(q: Queryable, b: Between, ofMeetings: ReadonlySet<string>): Promise<{ done: DayDone[]; repeating: Set<string> }> {
  const all = await rows<{
    id: string;
    kind: string;
    title: string;
    matterId: string;
    organizerId: string;
    deponent: string | null;
    hidden: boolean;
    videoUrl: string | null;
    location: string | null;
    timeZone: string;
    allDay: boolean;
    startsAt: string | null;
    endsAt: string | null;
    startDate: string | null;
    endDate: string | null;
    recurrence: string | null;
    seriesId: string | null;
    occurrence: string | null;
  }>(
    q,
    `select e.id::text as id, e.kind::text as kind, e.title, e.matter_id::text as "matterId", e.organizer_id::text as "organizerId", e.deponent, e.visibility = 'private' as hidden, e.video_url as "videoUrl", e.location,
            e.time_zone as "timeZone", e.all_day as "allDay", e.starts_at as "startsAt", e.ends_at as "endsAt", e.start_date::text as "startDate", e.end_date::text as "endDate",
            e.recurrence, e.series_id::text as "seriesId", e.occurrence
     from public.events e
     where e.workspace_id = $1 and e.matter_id = any($3::uuid[]) and e.deleted_at is null and e.kind in ('meeting', 'hearing', 'deposition', 'consultation')
       and (e.series_id is null or not exists (select 1 from public.events d where d.id = e.series_id and d.deleted_at is not null))
       and (e.organizer_id = $2 or exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = $2))
       and case
         when e.recurrence is not null then
           (case when e.all_day then e.start_date <= $6::date else e.starts_at < $5 end) and (e.repeats_until is null or e.repeats_until >= $6::date - 1)
         when e.all_day then e.start_date <= $6::date and e.end_date > $6::date
         else e.starts_at >= $4 and e.starts_at < $5
       end
     order by e.starts_at, e.start_date, e.id limit ${MOST * 2}`,
    [...params(b), b.day],
  );
  const series = all.filter((e) => e.recurrence !== null).map((e) => e.id);
  const [guests, skips, answers] = await Promise.all([guestsOf(q, all.map((e) => e.id)), exceptionKeys(q, b.firmId, series), occurrenceAnswers(q, series)]);
  const done = all.flatMap((e) => {
    const s = seriesOf(e);
    if (e.recurrence !== null && !s) return [];
    const times = s
      ? occurrences(s, { from: b.from, to: b.to, timeZone: b.timeZone }, skips.get(e.id)).map((o) => ({ key: o.key as string | null, startsAt: o.startsAt, endsAt: o.endsAt }))
      : [{ key: null, startsAt: e.startsAt, endsAt: e.endsAt }];
    return times.flatMap(({ key, startsAt, endsAt }): DayDone[] => {
      const [from, to] = [startsAt && iso(startsAt), endsAt && iso(endsAt)];
      // One that began the day before is on that day, and one that isn't over isn't done.
      if ((from && from < b.from) || (to && to > b.now) || (!to && b.to > b.now)) return [];
      if (ofMeetings.has(eventKey(e.id, key)) || (e.seriesId && ofMeetings.has(eventKey(e.seriesId, e.occurrence)))) return [];
      const invited = guestsAt(guests.get(e.id) ?? [], answers.get(e.id), key ?? "");
      if (invited.find((g) => g.id === b.me)?.response === "no") return [];
      const there = e.hidden ? [] : invited.filter((g) => g.response !== "no").map((g) => ({ userId: g.id, name: g.name, attendance: "unknown" as const }));
      return [
        {
          kind: "event",
          id: e.id,
          matterId: e.matterId,
          what: eventWhat(e.kind),
          title: e.title,
          href: `/calendar?date=${b.day}&event=${e.id}${key ? `&at=${encodeURIComponent(key)}` : ""}`,
          from,
          to,
          length: from && to ? lengthOf(from, to) : null,
          words: e.kind === "meeting" ? timeNarrative(howItHappened({ medium: null, videoUrl: e.videoUrl, location: e.location }), there, b.me) : eventWords(e.kind, e.hidden ? null : e.deponent),
        },
      ];
    });
  });
  return { done: done.slice(0, MOST), repeating: new Set(series) };
}

/** Calls and meetings they wrote up in Clients: how long is their own figure. */
async function activitiesOn(q: Queryable, b: Between): Promise<DayDone[]> {
  const all = await rows<{ id: string; kind: "call" | "meeting"; matterId: string; at: string; minutes: number | null; outcome: string | null; person: string | null }>(
    q,
    `select a.id::text as id, a.kind::text as kind, a.matter_id::text as "matterId", a.occurred_at as at, a.duration_minutes as minutes, a.outcome,
            nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), '') as person
     from public.activities a left join public.people p on p.id = a.person_id
     where a.workspace_id = $1 and a.created_by = $2 and a.matter_id = any($3::uuid[]) and a.deleted_at is null and a.kind in ('call', 'meeting')
       and coalesce(a.outcome, 'connected') in ('connected', 'left_voicemail') and a.occurred_at >= $4 and a.occurred_at < $5
     order by a.occurred_at, a.id limit ${MOST}`,
    params(b),
  );
  return all.map((a) => ({
    kind: "activity",
    id: a.id,
    matterId: a.matterId,
    what: a.kind === "call" ? "Call" : "Meeting",
    title: a.person ?? "",
    href: `/matters/${a.matterId}`,
    from: iso(a.at),
    to: null,
    length: a.minutes,
    words: activityWords(a.kind, a.outcome, a.person),
  }));
}

/** Documents they saved that day: from their first save to their last, which isn't how long they worked. */
async function documentsOn(q: Queryable, b: Between): Promise<DayDone[]> {
  const all = await rows<{ id: string; title: string; matterId: string; from: string; to: string }>(
    q,
    `select d.id::text as id, d.title, d.matter_id::text as "matterId", min(greatest(v.started_at, $4::timestamptz)) as "from", max(least(v.saved_at, $5::timestamptz)) as "to"
     from public.document_versions v join public.documents d on d.id = v.document_id
     where d.workspace_id = $1 and v.author_id = $2 and d.matter_id = any($3::uuid[]) and d.deleted_at is null and v.saved_at >= $4 and v.started_at < $5
     group by d.id order by 4, d.id limit ${MOST}`,
    params(b),
  );
  return all.map((d) => ({ kind: "document", id: d.id, matterId: d.matterId, what: "Document", title: d.title, href: `/docs/${d.id}`, from: iso(d.from), to: iso(d.to), length: null, words: documentWords(d.title) }));
}

async function agreementsOn(q: Queryable, b: Between): Promise<DayDone[]> {
  const all = await rows<{ id: string; title: string; matterId: string; from: string; did: string[] }>(
    q,
    `select a.id::text as id, a.title, a.matter_id::text as "matterId", min(x.at) as "from", json_agg(distinct x.did) as did
     from public.agreements a
     join lateral (
       select e.at, case e.kind when 'created' then 'created' when 'sent' then 'sent' else 'approved' end as did
       from public.agreement_events e
       where e.agreement_id = a.id and e.actor_id = $2 and e.kind in ('created', 'sent', 'approval_given', 'approval_changes') and e.at >= $4 and e.at < $5
       union all
       select a.updated_at, 'changed' where a.status = 'draft' and a.updated_by = $2 and a.updated_at >= $4 and a.updated_at < $5
     ) x on true
     where a.workspace_id = $1 and a.matter_id = any($3::uuid[]) and a.deleted_at is null
     group by a.id order by 4, a.id limit ${MOST}`,
    params(b),
  );
  return all.map((a) => ({ kind: "agreement", id: a.id, matterId: a.matterId, what: "Agreement", title: a.title, href: `/agreements/${a.id}`, from: iso(a.from), to: null, length: null, words: agreementWords(a.title, a.did) }));
}

/** Tasks they finished. A step of the firm's own checklists isn't work for the client. */
async function tasksOn(q: Queryable, b: Between): Promise<DayDone[]> {
  const all = await rows<{ id: string; title: string; matterId: string; at: string }>(
    q,
    `select t.id::text as id, t.title, t.matter_id::text as "matterId", t.completed_at as at
     from public.tasks t
     where t.workspace_id = $1 and t.completed_by = $2 and t.matter_id = any($3::uuid[]) and t.deleted_at is null and t.checklist_key is null
       and t.completed_at >= $4 and t.completed_at < $5
     order by t.completed_at, t.id limit ${MOST}`,
    params(b),
  );
  return all.map((t) => ({ kind: "task", id: t.id, matterId: t.matterId, what: "Task", title: t.title, href: `/matters/${t.matterId}`, from: iso(t.at), to: null, length: null, words: "" }));
}

/** The person's day, less what they've logged. Null when they record no time, or the day hasn't come. */
export async function dayTimeOn(q: Queryable, viewer: Pick<Viewer, "id" | "firm">, day: string): Promise<DayTime | null> {
  const firmId = viewer.firm.id;
  const [records, today, open] = await Promise.all([recordsTimeOn(q, firmId), billingTodayOn(q, firmId), timeMattersOn(q, firmId)]);
  if (!records || day > today) return null;
  const { timezone: timeZone } = viewer.firm;
  const { now } = (await row<{ now: string }>(q, "select private.billing_now($1) as now", [firmId]))!;
  const b: Between = { firmId, me: viewer.id, matters: open.map((m) => m.id), from: zonedTime(day, "00:00", timeZone), to: zonedTime(addDays(day, 1), "00:00", timeZone), now: iso(now), day, timeZone };

  const { done: meetings, ofEvents, eventOf } = await meetingsOn(q, b);
  const [{ done: events, repeating }, ...rest] = await Promise.all([eventsOn(q, b, ofEvents), activitiesOn(q, b), documentsOn(q, b), agreementsOn(q, b), tasksOn(q, b)]);
  const done = [...meetings, ...events, ...rest.flat()];
  // Their own time that day on each matter, and any of it, whichever day it's on now, that says it's from one of these.
  const logged = await rows<{ matterId: string; day: string; minutes: number; kind: DayKind | null; from: string | null; fromDay: string | null; meeting: string | null }>(
    q,
    `select t.matter_id::text as "matterId", t.work_date::text as day, t.minutes, t.from_kind as kind, t.from_id::text as "from", t.from_day::text as "fromDay", t.meeting_id::text as meeting
     from public.time_entries t
     where t.workspace_id = $1 and t.timekeeper_id = $2 and (t.work_date = $3::date or t.from_id = any($4::uuid[]) or t.meeting_id = any($4::uuid[]))`,
    [firmId, viewer.id, day, [...new Set([...done.map((t) => t.id), ...eventOf.values()])]],
  );

  const once = new Set<string>();
  const thatDay = new Set<string>();
  for (const e of logged) {
    if (e.meeting) once.add(`meeting:${e.meeting}`);
    if (!e.kind || !e.from) continue;
    once.add(`${e.kind}:${e.from}`);
    if (e.fromDay === day) thatDay.add(`${e.kind}:${e.from}`);
  }
  // A document, an agreement or a repeating event is worked on again another day. The rest happen once.
  const again = (t: DayDone) => t.kind === "document" || t.kind === "agreement" || (t.kind === "event" && repeating.has(t.id));
  const isLogged = (t: DayDone) => {
    const event = t.kind === "meeting" ? eventOf.get(t.id) : undefined;
    return (again(t) ? thatDay : once).has(dayKey(t)) || (event !== undefined && thatDay.has(`event:${event}`));
  };
  const things = dayThings(done.filter((t) => !isLogged(t)));

  const byId = new Map<string, TimeMatter>(open.map((m) => [m.id, m]));
  return {
    day,
    today,
    timeZone,
    matters: [...new Set(things.map((t) => t.matterId))].map((id) => {
      const m = byId.get(id)!;
      return { id, label: matterLabel(m), clientName: m.clientName, logged: logged.filter((e) => e.matterId === id && e.day === day).reduce((sum, e) => sum + e.minutes, 0) };
    }),
    things,
  };
}
