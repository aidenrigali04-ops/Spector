import "server-only";
import { sortForView, type MeetingState, type MeetingView, type NoteVisibility } from "@spector/core/meetings";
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
  json_build_object('id', s.organizer_id, 'name', coalesce(nullif(p.display_name, ''), p.email, 'Former member')) as organizer`;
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
  visibility: NoteVisibility;
  revision: number;
  updatedAt: string;
}

/** One meeting, its notes the person can read, and whether they run it. */
export interface MeetingDetail extends Omit<MeetingRow, "notes"> {
  mine: boolean;
  completedAt: string | null;
  completedBy: Named | null;
  /** The person's own notes first, oldest first; then colleagues' shared notes. */
  notes: MeetingNote[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A meeting by id, or null when it doesn't exist or the person can't open it: the two look the same. */
export async function meetingDetail(id: string): Promise<MeetingDetail | null> {
  if (!UUID.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const meeting = await row<Omit<MeetingDetail, "mine" | "notes"> & { organizerId: string }>(
      q,
      `select ${MEETING_SELECT}, s.organizer_id as "organizerId", s.completed_at as "completedAt",
         case when s.completed_by is null then null
           else json_build_object('id', s.completed_by, 'name', coalesce(nullif(cp.display_name, ''), cp.email, 'Former member')) end as "completedBy"
       ${MEETING_FROM}
       left join public.profiles cp on cp.id = s.completed_by
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    );
    if (!meeting) return null;
    const notes = await rows<MeetingNote>(
      q,
      `select n.id, n.body, n.visibility, n.revision, n.updated_at as "updatedAt",
         json_build_object('id', n.author_id, 'name', coalesce(nullif(p.display_name, ''), p.email, 'Former member')) as author
       from public.meeting_notes n left join public.profiles p on p.id = n.author_id
       where n.session_id = $1
       order by (n.author_id = $2) desc, n.created_at asc`,
      [id, viewer.id],
    );
    const { organizerId, ...rest } = meeting;
    return { ...rest, mine: organizerId === viewer.id, notes };
  });
}
