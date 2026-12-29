import "server-only";
import type { BillableKind } from "@spector/core";
import { howItHappened, minutesLong, timeNarrative, type Attendance, type MeetingMedium } from "@spector/core/meetings";
import type { Queryable } from "@spector/db";
import { matterLabel } from "@/lib/billing-time";
import { recordsTimeOn, workItemsOn } from "@/server/billing/time";
import { asViewer, row, tryAsViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * One's own time on a meeting: what the dialog starts from, and saving it. The entry is Invoicing's, made by its own
 * `time_entry_save`, so its rules on who records, on what and at which rate are the ones that count.
 */

export interface MeetingTime {
  matter: { id: string; label: string };
  /** The day it goes on: the one the meeting started on, on the firm's clock, as the Time page counts days. */
  day: string;
  /** The meeting's length; null when its times don't say how long anybody worked, as for one that's down for whole days. */
  minutes: number | null;
  /** The first words of the entry. */
  words: string;
  /** The person's own time on that matter that day, in minutes, from anywhere; 0 for none. */
  logged: number;
  /** Why no time can go on it now. */
  closed: "matter" | "canceled" | "not_started" | null;
}

/** Whether the person records time at all: staff don't. */
export const recordsTime = (): Promise<boolean> => asViewer((q, viewer) => recordsTimeOn(q, viewer.firm.id));

/** Null when the meeting isn't there for whoever asks, isn't on a matter they work on, or they record no time. */
export const timeOnMeeting = (id: string): Promise<MeetingTime | null> => asViewer((q, viewer) => timeOn(q, viewer, id));

/** A meeting made from an all-day event runs from midnight to midnight on the event's own clock, and is on that clock's day. */
const AT_MIDNIGHT = (at: string) => `(${at} at time zone s.time_zone)::time = '00:00'`;

async function timeOn(q: Queryable, viewer: Viewer, id: string): Promise<MeetingTime | null> {
  if (!(await recordsTimeOn(q, viewer.firm.id))) return null;
  const m = await row<{
    matterId: string;
    number: string | null;
    name: string;
    day: string;
    startsAt: string;
    endsAt: string;
    wholeDays: boolean;
    matterClosed: boolean;
    canceled: boolean;
    started: boolean;
    medium: MeetingMedium | null;
    videoUrl: string | null;
    location: string | null;
    people: { userId: string | null; name: string; attendance: Attendance }[] | null;
  }>(
    q,
    `select x.*, (x."startsAt" at time zone case when x."wholeDays" then x.zone else x."firmZone" end)::date::text as day
     from (
       select m.id::text as "matterId", m.number, m.name, m.status::text = 'closed' as "matterClosed", s.state = 'canceled' as canceled,
              s.starts_at <= now() as started, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as zone, coalesce(w.timezone, 'UTC') as "firmZone",
              ${AT_MIDNIGHT("s.starts_at")} and ${AT_MIDNIGHT("s.ends_at")} as "wholeDays", s.medium, ev.video_url as "videoUrl", ev.location,
              (select json_agg(json_build_object('userId', mp.user_id, 'name', coalesce(mp.guest_name, nullif(p.display_name, ''), p.email, 'Former member'), 'attendance', mp.attendance)
                               order by mp.added_at, mp.id)
               from public.meeting_participants mp left join public.profiles p on p.id = mp.user_id where mp.session_id = s.id) as people
       from public.meeting_sessions s
       join public.workspaces w on w.id = s.workspace_id
       join public.matters m on m.id = s.matter_id
       left join public.events ev on ev.id = s.event_id
       where s.id = $1 and s.workspace_id = $2 and m.deleted_at is null and private.can_read_matter(m.id) and not private.views_matter_only(m.id)
     ) x`,
    [id, viewer.firm.id],
  );
  if (!m) return null;
  const mine = await workItemsOn(q, viewer.firm.id, { from: m.day, to: m.day, person: viewer.id, kind: "time" });
  const long = minutesLong(m.startsAt, m.endsAt);
  return {
    matter: { id: m.matterId, label: matterLabel(m) },
    day: m.day,
    minutes: m.wholeDays || long < 1 || long > 1_440 ? null : long,
    words: timeNarrative(howItHappened(m), m.people ?? [], viewer.id),
    logged: mine.filter((w) => w.matterId === m.matterId).reduce((sum, w) => sum + (w.minutes ?? 0), 0),
    closed: m.matterClosed ? "matter" : m.canceled ? "canceled" : m.started ? null : "not_started",
  };
}

/** What the dialog showed when it was sent. */
export interface TimeShown {
  matter: string;
  day: string;
  logged: number;
}
export type TimeSaved = { saved: true } | { saved: false; time: MeetingTime | null };

/**
 * Saves the person's own time on the meeting, if everything they were shown still holds; otherwise nothing is saved,
 * and `time` is what's there now. The look and the save are one step for one person, matter and day: of two tries that
 * overlap, the second waits for the first and then sees its time.
 */
export function logTimeOnMeeting(id: string, shown: TimeShown, entry: { minutes: number; narrative: string; billable: BillableKind }) {
  return tryAsViewer(async (q, viewer): Promise<TimeSaved> => {
    await q.query("select pg_advisory_xact_lock(hashtextextended('meeting-time:' || $1::text || ':' || $2::text || ':' || $3::text, 0))", [viewer.id, shown.matter, shown.day]);
    const time = await timeOn(q, viewer, id);
    if (!time || time.closed || time.matter.id !== shown.matter || time.day !== shown.day || time.logged !== shown.logged) return { saved: false, time };
    await q.query("select public.time_entry_save(null, null, $1::jsonb)", [
      JSON.stringify({ matter_id: time.matter.id, work_date: time.day, minutes: entry.minutes, narrative: entry.narrative.trim(), billable: entry.billable, meeting_id: id }),
    ]);
    return { saved: true };
  });
}
