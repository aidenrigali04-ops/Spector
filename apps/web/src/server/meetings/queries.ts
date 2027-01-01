import "server-only";
import { consentStanding, howItHappened, onCalendar, sortForView, type Attendance, type MeetingEvent, type MeetingMedium, type MeetingTemplate, type ParticipantRole, type ConsentPurpose, type ConsentRecord, type ConsentStanding, type MeetingState, type MeetingView, type NoteVisibility } from "@spector/core/meetings";
import type { ActionItem } from "@/app/(paper)/(app)/meetings/actions";
import { type ViewOnly, viewOnly } from "@/server/crm/view-only";
import { asViewer, row, rows } from "@/server/sql";

/*
 * M7 Meetings, slice 1: the three lists and one meeting with its notes, read as the signed-in member. Row-level
 * security decides what they see: a meeting on a matter they can't open isn't there, and a colleague's private
 * note never leaves the database.
 */

interface Named {
  id: string;
  name: string;
}

/** A meeting as a list shows it. */
export interface MeetingRow {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  state: MeetingState;
  client: Named | null;
  matter: Named | null;
  organizer: Named;
  /** Notes the person can read on it: their own and colleagues' shared ones. */
  notes: number;
  /** The calendar event it was opened from (slice 3): the event, a repeating one's series, and which time of it. */
  event: { id: string; occurrence: string | null } | null;
}

/** How many meetings each list holds. */
export type MeetingCounts = Record<MeetingView, number>;

/** The most a list shows; older ones wait for search (a later slice). */
const LIST_LIMIT = 200;

const VIEW_WHERE: Record<MeetingView, string> = {
  upcoming: "s.state = 'scheduled' and s.ends_at > now()",
  review: "s.state = 'scheduled' and s.ends_at <= now()",
  completed: "s.state <> 'scheduled'",
};
const VIEW_ORDER: Record<MeetingView, string> = { upcoming: "s.starts_at asc", review: "s.starts_at desc", completed: "s.starts_at desc" };

const MEETING_SELECT = `
  s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone", s.state,
  case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
  case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter,
  json_build_object('id', s.organizer_id, 'name', coalesce(nullif(p.display_name, ''), p.email, 'Former member')) as organizer,
  case when s.event_id is null then null else json_build_object('id', s.event_id, 'occurrence', s.occurrence) end as event`;
const MEETING_FROM = `
  from public.meeting_sessions s
  left join public.clients c on c.id = s.client_id
  left join public.matters m on m.id = s.matter_id
  left join public.profiles p on p.id = s.organizer_id`;

/** One list, and how many each list holds. */
export async function listMeetings(view: MeetingView): Promise<{ meetings: MeetingRow[]; counts: MeetingCounts }> {
  return asViewer(async (q, viewer) => {
    const [meetings, counts] = await Promise.all([
      rows<MeetingRow>(
        q,
        `select ${MEETING_SELECT},
           (select count(*)::int from public.meeting_notes n where n.session_id = s.id) as notes
         ${MEETING_FROM}
         where s.workspace_id = $1 and ${VIEW_WHERE[view]}
         order by ${VIEW_ORDER[view]}
         limit ${LIST_LIMIT}`,
        [viewer.firm.id],
      ),
      row<MeetingCounts>(
        q,
        `select count(*) filter (where ${VIEW_WHERE.upcoming})::int as upcoming,
                count(*) filter (where ${VIEW_WHERE.review})::int as review,
                count(*) filter (where ${VIEW_WHERE.completed})::int as completed
         from public.meeting_sessions s where s.workspace_id = $1`,
        [viewer.firm.id],
      ),
    ]);
    return { meetings: sortForView(view, meetings), counts: counts ?? { upcoming: 0, review: 0, completed: 0 } };
  });
}

/** A note as the meeting page shows it. */
export interface MeetingNote {
  id: string;
  author: Named;
  body: string;
  /** The note as the editor holds it (R2); null for one written before the notepad, whose body is its text. */
  doc: object | null;
  visibility: NoteVisibility;
  revision: number;
  updatedAt: string;
}

/** One meeting, its notes the person can read, and whether they run it. */
export interface MeetingDetail extends Omit<MeetingRow, "notes"> {
  /** Its time is its event's, as Calendar has it now: it's changed there. */
  timeFromCalendar: boolean;
  /** Theirs to run: they organize it, and work on its matter or client. */
  mine: boolean;
  /** They can only look at its matter or client (Firm setup, Slice 4b): their private notes and own answers stay theirs. */
  viewOnly: ViewOnly | null;
  /** The template its notes follow (R2). */
  template: MeetingTemplate | null;
  /** How it happens: its own medium, else its event's video link or place ("Zoom", "Phone"); null when nothing says. */
  how: string | null;
  /** Its own medium, when it has one: a follow-up keeps it (redesign R3). */
  medium: MeetingMedium | null;
  completedAt: string | null;
  completedBy: Named | null;
  /** The person's own notes first, oldest first; then colleagues' shared notes. */
  notes: MeetingNote[];
  /** Who was invited or joined, in the order they were added. */
  participants: MeetingParticipant[];
  /** Tasks made from its notes (slice 4), soonest due first, with the words each came from. */
  tasks: (ActionItem & { fromText: string })[];
}

/** A person in a meeting: a member or a guest, invited or a late joiner, their attendance and their consent. */
export interface MeetingParticipant {
  id: string;
  userId: string | null;
  name: string;
  email: string | null;
  invited: boolean;
  /** Who they are in the meeting, as its organizer said (R2); null when nobody said. */
  role: ParticipantRole | null;
  attendance: Attendance;
  attendanceSource: "organizer" | "self" | null;
  attendanceMarkedBy: string | null;
  attendanceMarkedAt: string | null;
  /** Each purpose's standing, from their latest decision. */
  consent: Record<ConsentPurpose, ConsentStanding>;
  /** Every decision, oldest first, as recorded. */
  history: (ConsentRecord & { recordedByName: string })[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A meeting still to be held, at the time its event has now: it copies that time when it's opened from Calendar, and
 * the event can move without it being opened again. Its own time when it has no event, or Calendar no longer has it.
 */
export function atCalendarTime<T extends { startsAt: string; endsAt: string; state: MeetingState }>(m: T, event: MeetingEvent | null): T & { timeFromCalendar: boolean } {
  const now = event && m.state === "scheduled" ? onCalendar(m, event, new Date()) : null;
  return now?.state === "scheduled" ? { ...m, startsAt: now.startsAt, endsAt: now.endsAt, timeFromCalendar: true } : { ...m, timeFromCalendar: false };
}

/** A meeting by id, or null when it doesn't exist or the person can't open it: the two look the same. */
export async function meetingDetail(id: string): Promise<MeetingDetail | null> {
  if (!UUID.test(id)) return null;
  const detail = await asViewer(async (q, viewer) => {
    const meeting = await row<
      Omit<MeetingDetail, "mine" | "viewOnly" | "notes" | "how" | "medium" | "timeFromCalendar"> & { organizerId: string; medium: MeetingMedium | null; videoUrl: string | null; location: string | null; now: MeetingEvent | null }
    >(
      q,
      `select ${MEETING_SELECT}, s.organizer_id as "organizerId", s.completed_at as "completedAt", s.template, s.medium,
         ev.video_url as "videoUrl", ev.location, private.meeting_on_calendar(s) as now,
         case when s.completed_by is null then null
           else json_build_object('id', s.completed_by, 'name', coalesce(nullif(cp.display_name, ''), cp.email, 'Former member')) end as "completedBy"
       ${MEETING_FROM}
       left join public.profiles cp on cp.id = s.completed_by
       left join public.events ev on ev.id = s.event_id
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    );
    if (!meeting) return null;
    const notes = await rows<MeetingNote>(
      q,
      `select n.id, n.body, n.doc, n.visibility, n.revision, n.updated_at as "updatedAt",
         json_build_object('id', n.author_id, 'name', coalesce(nullif(p.display_name, ''), p.email, 'Former member')) as author
       from public.meeting_notes n left join public.profiles p on p.id = n.author_id
       where n.session_id = $1
       order by (n.author_id = $2) desc, n.created_at asc`,
      [id, viewer.id],
    );
    const people = await rows<Omit<MeetingParticipant, "consent" | "history"> & { history: MeetingParticipant["history"] | null }>(
      q,
      `select mp.id, mp.user_id as "userId",
         coalesce(mp.guest_name, nullif(p.display_name, ''), p.email, 'Former member') as name,
         coalesce(mp.guest_email, p.email) as email, mp.invited, mp.role, mp.attendance,
         mp.attendance_source as "attendanceSource",
         coalesce(nullif(mb.display_name, ''), mb.email) as "attendanceMarkedBy",
         mp.attendance_marked_at as "attendanceMarkedAt",
         (select json_agg(json_build_object('purpose', c.purpose, 'decision', c.decision, 'decidedAt', c.decided_at,
                   'noticeVersion', c.notice_version, 'recordedBy', c.recorded_by,
                   'recordedByName', coalesce(nullif(rp.display_name, ''), rp.email, 'Former member'))
                 order by c.decided_at, c.recorded_at)
            from public.meeting_consents c left join public.profiles rp on rp.id = c.recorded_by
           where c.participant_id = mp.id) as history
       from public.meeting_participants mp
       left join public.profiles p on p.id = mp.user_id
       left join public.profiles mb on mb.id = mp.attendance_marked_by
       where mp.session_id = $1
       order by mp.added_at, mp.id`,
      [id],
    );
    const participants = people.map((x) => ({ ...x, history: x.history ?? [], consent: consentStanding(x.history ?? []) }));
    const { organizerId, medium, videoUrl, location, now, ...rest } = meeting;
    const tasks = await rows<ActionItem & { fromText: string }>(
      q,
      `select t.id, t.title, coalesce(nullif(p.display_name, ''), p.email, 'Former member') as owner, t.due_at as "dueAt",
         t.completed_at is not null as done, t.commitment, t.from_text as "fromText"
       from public.tasks t left join public.profiles p on p.id = t.assignee_id
       where t.meeting_id = $1 and t.workspace_id = $2 and t.deleted_at is null
       order by t.due_at nulls last, t.created_at`,
      [id, viewer.firm.id],
    );
    return { ...atCalendarTime(rest, now), how: howItHappened({ medium, videoUrl, location }), medium, mine: organizerId === viewer.id, notes, participants, tasks };
  });
  if (!detail) return null;
  // Its matter says who works on it; a meeting with a client alone, the client.
  const only = detail.matter ? await viewOnly("matter", detail.matter.id) : detail.client ? await viewOnly("client", detail.client.id) : null;
  return { ...detail, mine: detail.mine && !only, viewOnly: only };
}
