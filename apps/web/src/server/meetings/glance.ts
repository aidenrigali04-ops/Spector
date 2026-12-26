import "server-only";
import { howItHappened, type MeetingMedium, type MeetingState, type ParticipantRole } from "@spector/core/meetings";
import { asViewer, row, rows } from "@/server/sql";

/*
 * A meeting outside Meetings (redesign R5): what the shell's preview shows of one, and what ⌘K finds. Read as the
 * signed-in member, so row-level security decides both: a meeting they can't open isn't found, and a colleague's
 * private note never leaves the database.
 */

interface Named {
  id: string;
  name: string;
}

/** What the preview shows of a meeting. */
export interface MeetingGlance {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  state: MeetingState;
  /** "Zoom", "Phone", "In person"; null when nothing says. */
  how: string | null;
  /** Its time has passed and nobody has marked it completed or canceled. */
  needsReview: boolean;
  client: Named | null;
  matter: (Named & { number: string | null }) | null;
  organizer: string;
  people: { id: string; name: string; role: ParticipantRole | null; member: boolean }[];
  /** The notes the person can read that say something, their own first, each cut to its first lines. */
  notes: { id: string; author: string; mine: boolean; private: boolean; text: string }[];
  tasks: { id: string; title: string; owner: string; dueAt: string | null; done: boolean }[];
}

/** The most of a note the preview reads; the meeting has the rest. */
const NOTE_CUT = 600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WHO = "coalesce(nullif(p.display_name, ''), p.email, 'Former member')";

/** A meeting at a glance, or null when it isn't there or the person can't open it: the two look the same. */
export async function meetingGlance(id: string): Promise<MeetingGlance | null> {
  if (!UUID.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const found = await row<Omit<MeetingGlance, "how" | "people" | "notes" | "tasks"> & { medium: MeetingMedium | null; videoUrl: string | null; location: string | null }>(
      q,
      `select s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.time_zone as "timeZone", s.state, s.medium,
         e.video_url as "videoUrl", e.location, (s.state = 'scheduled' and s.ends_at <= now()) as "needsReview",
         case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
         case when m.id is null then null else json_build_object('id', m.id, 'name', m.name, 'number', m.number) end as matter,
         ${WHO} as organizer
       from public.meeting_sessions s
       left join public.clients c on c.id = s.client_id
       left join public.matters m on m.id = s.matter_id
       left join public.events e on e.id = s.event_id
       left join public.profiles p on p.id = s.organizer_id
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    );
    if (!found) return null;
    const { medium, videoUrl, location, ...meeting } = found;
    const [people, notes, tasks] = await Promise.all([
      rows<MeetingGlance["people"][number]>(
        q,
        `select mp.id, coalesce(mp.guest_name, nullif(p.display_name, ''), p.email, 'Former member') as name, mp.role, mp.user_id is not null as member
         from public.meeting_participants mp left join public.profiles p on p.id = mp.user_id
         where mp.session_id = $1 order by mp.added_at, mp.id`,
        [id],
      ),
      rows<MeetingGlance["notes"][number]>(
        q,
        `select n.id, ${WHO} as author, n.author_id = $2 as mine, n.visibility = 'private' as private, left(btrim(n.body), ${NOTE_CUT}) as text
         from public.meeting_notes n left join public.profiles p on p.id = n.author_id
         where n.session_id = $1 and btrim(n.body) <> ''
         order by (n.author_id = $2) desc, n.visibility = 'private', n.created_at`,
        [id, viewer.id],
      ),
      rows<MeetingGlance["tasks"][number]>(
        q,
        `select t.id, t.title, ${WHO} as owner, t.due_at as "dueAt", t.completed_at is not null as done
         from public.tasks t left join public.profiles p on p.id = t.assignee_id
         where t.meeting_id = $1 and t.workspace_id = $2 and t.deleted_at is null
         order by t.completed_at is not null, t.due_at nulls last, t.created_at`,
        [id, viewer.firm.id],
      ),
    ]);
    return { ...meeting, how: howItHappened({ medium, videoUrl, location }), people, notes, tasks };
  });
}
