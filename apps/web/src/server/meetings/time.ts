import "server-only";
import { matterLabel } from "@/lib/billing-time";
import { recordsTimeOn, workItemsOn } from "@/server/billing/time";
import { asViewer, row } from "@/server/sql";

/*
 * What logging one's time from a meeting starts from: the matter it's on, its day and length, and what the person has
 * on that matter that day already. The entry itself is Invoicing's, saved the way its Time page saves one.
 */

export interface MeetingTime {
  matter: { id: string; label: string };
  /** The day it goes on: the one the meeting started on, on the firm's clock, as the Time page counts days. */
  day: string;
  /** The person's own time on that matter that day, in minutes, from anywhere; 0 for none. */
  logged: number;
  /** Why no time can go on it now. */
  closed: "matter" | "canceled" | "not_started" | null;
}

/** Whether the person records time at all: staff don't. */
export const recordsTime = (): Promise<boolean> => asViewer((q, viewer) => recordsTimeOn(q, viewer.firm.id));

/** Null when the meeting isn't there for whoever asks, isn't on a matter they work on, or they record no time. */
export async function timeOnMeeting(id: string): Promise<MeetingTime | null> {
  return asViewer(async (q, viewer) => {
    if (!(await recordsTimeOn(q, viewer.firm.id))) return null;
    const m = await row<{ matterId: string; number: string | null; name: string; day: string; matterClosed: boolean; canceled: boolean; started: boolean }>(
      q,
      `select m.id::text as "matterId", m.number, m.name, m.status::text = 'closed' as "matterClosed", s.state = 'canceled' as canceled, s.starts_at <= now() as started,
              (s.starts_at at time zone coalesce(w.timezone, 'UTC'))::date::text as day
       from public.meeting_sessions s
       join public.workspaces w on w.id = s.workspace_id
       join public.matters m on m.id = s.matter_id
       where s.id = $1 and s.workspace_id = $2 and m.deleted_at is null and private.can_read_matter(m.id) and not private.views_matter_only(m.id)`,
      [id, viewer.firm.id],
    );
    if (!m) return null;
    const mine = await workItemsOn(q, viewer.firm.id, { from: m.day, to: m.day, person: viewer.id, kind: "time" });
    return {
      matter: { id: m.matterId, label: matterLabel(m) },
      day: m.day,
      logged: mine.filter((w) => w.matterId === m.matterId).reduce((sum, w) => sum + (w.minutes ?? 0), 0),
      closed: m.matterClosed ? "matter" : m.canceled ? "canceled" : m.started ? null : "not_started",
    };
  });
}
