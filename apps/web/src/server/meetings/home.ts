import "server-only";
import { dayIn, howItHappened, type MeetingMedium, type MeetingsFolder, type MeetingState } from "@spector/core/meetings";
import { calendarWeek, type EventKind } from "@/server/calendar/week";
import { asViewer, row, rows, tryAsViewer } from "@/server/sql";
import { getViewer } from "@/server/viewer";
import { meetingsIn } from "./search";

/*
 * M7 Meetings redesign, R1: what Home reads. Coming up is the person's calendar: their meetings, hearings,
 * depositions and consultations from Calendar (each with its meeting when one was started), and meetings planned
 * without an event. Below it, the meetings that have happened, newest first, by day. The sidebar's folders count
 * meetings by matter. Row-level security decides what any of it holds: a meeting on a matter the person can't open
 * isn't there, and neither is a colleague's private note.
 */

interface Named {
  id: string;
  name: string;
}

/** Event kinds that take meeting notes (`public.meeting_for_event` refuses the rest). */
const NOTE_KINDS: ReadonlySet<EventKind> = new Set(["meeting", "hearing", "deposition", "consultation"]);
const KIND_LABEL: Partial<Record<EventKind, string>> = { hearing: "Hearing", deposition: "Deposition", consultation: "Consultation" };

/** Something on the Coming up card: a calendar event the person is in, or a meeting planned without one. */
export interface ComingUp {
  key: string;
  title: string;
  startsAt: string;
  endsAt: string;
  /** "Zoom", "Phone", "In person"; null when nothing says. */
  how: string | null;
  /** "Hearing", "Deposition" or "Consultation"; null for a plain meeting. */
  kind: string | null;
  client: Named | null;
  matter: Named | null;
  /** The calendar event and which time of it, for Take notes; null for a meeting planned without one. */
  event: { id: string; occurrence: string | null } | null;
  /** Its meeting, once someone has started one. */
  meetingId: string | null;
}

/** A meeting in Home's list. */
export interface HomeMeeting {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  state: MeetingState;
  how: string | null;
  client: Named | null;
  matter: Named | null;
  /** The first few people in it, by first name, and how many there are in all. */
  people: string[];
  peopleCount: number;
  /** Notes the person can read on it. */
  notes: number;
  /** It has notes, and every one the person can read is private: nothing on it is shared with the matter. */
  privateOnly: boolean;
  /** Its time has passed and nobody has marked it completed or canceled. */
  needsReview: boolean;
}

/** A matter in the sidebar, with how many meetings are filed to it. */
export interface MatterFolder extends Named {
  count: number;
}

export interface MeetingsHomeData {
  /** The firm's zone: days and times are read on it, as the rest of Meetings reads them. */
  timeZone: string;
  /** Home's Coming up, soonest first, up to three days that have something. Empty in a folder or a search. */
  comingUp: ComingUp[];
  meetings: HomeMeeting[];
  /** Whether there were more meetings than the list shows. */
  more: boolean;
  folders: { matters: MatterFolder[]; unfiled: number };
  /** The matter a matter folder is for, when the person can open it. */
  matter: Named | null;
}

/** The most Home lists at once; a search finds older ones. */
const LIST_LIMIT = 100;
/** The matters the sidebar lists, most recently met first. */
const FOLDER_LIMIT = 8;
/** How many days Coming up shows. */
const COMING_DAYS = 3;
const COMING_MAX = 8;

/** Escapes a search for `ilike`. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function meetingsHome(folder: MeetingsFolder, q: string): Promise<MeetingsHomeData> {
  const home = folder.kind === "home" && q === "";
  const [listed, folders, coming] = await Promise.all([listed_(folder, q, home), folderCounts(), home ? comingUp() : Promise.resolve(null)]);
  return { ...listed, folders, comingUp: coming ?? [] };
}

async function listed_(folder: MeetingsFolder, q: string, home: boolean) {
  // Home lists what has happened (Coming up holds what hasn't); a folder or a search lists everything in it.
  const found = await meetingsIn({ folder: folder.kind === "home" && q ? "all" : folder.kind, matterId: folder.kind === "matter" ? folder.matterId : undefined, q: q || null, take: LIST_LIMIT + 1 });
  return asViewer(async (db, viewer) => {
    const params: unknown[] = [viewer.firm.id];
    /** Adds a parameter and gives its placeholder: Postgres refuses one that's sent and not used. */
    const p = (value: unknown) => `$${params.push(value)}`;
    const where = found ? [`s.workspace_id = $1 and s.id = any(${p(found.map((m) => m.id))}::uuid[])`] : beforeSearch(folder, q, home, viewer.id, p);
    const [list, matter] = await Promise.all([
      rows<Omit<HomeMeeting, "how"> & { medium: MeetingMedium | null; videoUrl: string | null; location: string | null }>(
        db,
        `select s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.state, s.medium,
           e.video_url as "videoUrl", e.location,
           case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
           case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter,
           coalesce(pp.names, '{}') as people, coalesce(pp.total, 0) as "peopleCount",
           coalesce(nn.total, 0) as notes, coalesce(nn.total > 0 and nn.shared = 0, false) as "privateOnly",
           (s.state = 'scheduled' and s.ends_at <= now()) as "needsReview"
         from public.meeting_sessions s
         left join public.clients c on c.id = s.client_id
         left join public.matters m on m.id = s.matter_id
         left join public.events e on e.id = s.event_id
         left join lateral (
           select (array_agg(split_part(coalesce(mp.guest_name, nullif(p.display_name, ''), split_part(p.email, '@', 1), 'Former member'), ' ', 1)
                     order by mp.added_at, mp.id))[1:3] as names,
                  count(*)::int as total
           from public.meeting_participants mp left join public.profiles p on p.id = mp.user_id
           where mp.session_id = s.id
         ) pp on true
         left join lateral (
           select count(*)::int as total, count(*) filter (where n.visibility = 'matter')::int as shared
           from public.meeting_notes n where n.session_id = s.id
         ) nn on true
         where ${where.join(" and ")}
         order by s.starts_at desc, s.id
         limit ${LIST_LIMIT + 1}`,
        params,
      ),
      folder.kind === "matter"
        ? row<Named>(db, "select id, name from public.matters where id = $1 and workspace_id = $2", [folder.matterId, viewer.firm.id])
        : Promise.resolve(null),
    ]);
    const meetings: HomeMeeting[] = list.slice(0, LIST_LIMIT).map(({ medium, videoUrl, location, ...m }) => ({ ...m, how: howItHappened({ medium, videoUrl, location }) }));
    return {
      timeZone: viewer.firm.timezone,
      meetings,
      more: list.length > LIST_LIMIT,
      matter,
    };
  });
}

/** The sidebar's folders: the matters met on most recently, and how many meetings are filed to none. */
async function folderCounts(): Promise<MeetingsHomeData["folders"]> {
  const { data, error } = await tryAsViewer((db, viewer) => rows<{ id: string | null; name: string | null; count: number }>(db, "select matter_id as id, name, meetings as count from private.meeting_folders($1, $2)", [viewer.firm.id, FOLDER_LIMIT]));
  if (data) return { matters: data.filter((f): f is MatterFolder => f.id !== null), unfiled: data.find((f) => f.id === null)?.count ?? 0 };
  if (error.code !== "42883") throw new Error(`Couldn't read the meetings' folders: ${error.message}`);
  // The migration that counts them hasn't run yet.
  return asViewer(async (db, viewer) => {
    const [matters, unfiled] = await Promise.all([
      rows<MatterFolder>(
        db,
        `select m.id, m.name, count(*)::int as count
         from public.meeting_sessions s join public.matters m on m.id = s.matter_id
         where s.workspace_id = $1 and s.state <> 'canceled'
         group by m.id, m.name
         order by max(s.starts_at) desc, m.name
         limit ${FOLDER_LIMIT}`,
        [viewer.firm.id],
      ),
      row<{ count: number }>(
        db,
        "select count(*)::int as count from public.meeting_sessions s where s.workspace_id = $1 and s.matter_id is null and s.state <> 'canceled'",
        [viewer.firm.id],
      ),
    ]);
    return { matters, unfiled: unfiled?.count ?? 0 };
  });
}

/** Which meetings a list has, as conditions on them: for a database without `private.meetings_in` yet. */
function beforeSearch(folder: MeetingsFolder, q: string, home: boolean, me: string, p: (value: unknown) => string): string[] {
  const where = ["s.workspace_id = $1"];
  if (home) where.push("s.starts_at <= now()");
  if (folder.kind === "shared") where.push(`s.organizer_id <> ${p(me)}`);
  if (folder.kind === "mine") {
    const id = p(me);
    where.push(`(s.organizer_id = ${id} or exists (select 1 from public.meeting_notes n where n.session_id = s.id and n.author_id = ${id}))`);
  }
  if (folder.kind === "unfiled") where.push("s.matter_id is null and s.state <> 'canceled'");
  if (folder.kind === "matter") where.push(`s.matter_id = ${p(folder.matterId)}`);
  if (q) {
    const text = p(like(q));
    where.push(`(s.title ilike ${text} or exists (select 1 from public.meeting_notes n where n.session_id = s.id and n.body ilike ${text}))`);
  }
  return where;
}

/**
 * Coming up: the person's own calendar for the next four weeks (as Calendar's Schedule reads it, repeating events
 * included), the events they organize or haven't declined that take notes, plus meetings they run or are in that
 * have no event. The first three days that have something, at most eight.
 */
async function comingUp(): Promise<ComingUp[]> {
  const viewer = await getViewer();
  const now = new Date();
  const week = await calendarWeek(dayIn(now, viewer.firm.timezone), "schedule");
  const events = week.events.filter(
    (e) =>
      NOTE_KINDS.has(e.kind) &&
      !e.allDay &&
      e.startsAt !== null &&
      e.endsAt !== null &&
      Date.parse(e.endsAt) > now.getTime() &&
      (e.organizer.id === viewer.id || (e.myResponse !== null && e.myResponse !== "no")),
  );
  return asViewer(async (db) => {
    const [started, planned] = await Promise.all([
      events.length
        ? rows<{ id: string; eventId: string; occurrence: string | null }>(
            db,
            `select s.id, s.event_id as "eventId", s.occurrence from public.meeting_sessions s
             where s.workspace_id = $1 and s.event_id = any($2::uuid[])`,
            [viewer.firm.id, [...new Set(events.map((e) => e.seriesId ?? e.id))]],
          )
        : Promise.resolve([]),
      rows<{ id: string; title: string; startsAt: string; endsAt: string; medium: MeetingMedium | null; client: Named | null; matter: Named | null }>(
        db,
        `select s.id, s.title, s.starts_at as "startsAt", s.ends_at as "endsAt", s.medium,
           case when c.id is null then null else json_build_object('id', c.id, 'name', c.name) end as client,
           case when m.id is null then null else json_build_object('id', m.id, 'name', m.name) end as matter
         from public.meeting_sessions s
         left join public.clients c on c.id = s.client_id
         left join public.matters m on m.id = s.matter_id
         where s.workspace_id = $1 and s.event_id is null and s.state = 'scheduled' and s.ends_at > now() and s.starts_at < $3
           and (s.organizer_id = $2 or exists (select 1 from public.meeting_participants mp where mp.session_id = s.id and mp.user_id = $2))
         order by s.starts_at
         limit ${COMING_MAX}`,
        [viewer.firm.id, viewer.id, week.range.to],
      ),
    ]);
    const meetingOf = new Map(started.map((s) => [`${s.eventId}|${s.occurrence ?? ""}`, s.id]));
    const items: ComingUp[] = [
      ...events.map((e) => ({
        key: `e:${e.id}|${e.occurrence ?? ""}`,
        title: e.title,
        startsAt: e.startsAt!,
        endsAt: e.endsAt!,
        how: howItHappened({ medium: null, videoUrl: e.videoUrl, location: e.location }),
        kind: KIND_LABEL[e.kind] ?? null,
        client: e.client,
        matter: e.matter,
        event: { id: e.id, occurrence: e.occurrence },
        meetingId: meetingOf.get(`${e.seriesId ?? e.id}|${e.occurrence ?? ""}`) ?? null,
      })),
      ...planned.map(({ medium, ...s }) => ({
        ...s,
        key: `m:${s.id}`,
        how: howItHappened({ medium, videoUrl: null, location: null }),
        kind: null,
        event: null,
        meetingId: s.id,
      })),
    ].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const dayOf = (i: ComingUp) => dayIn(new Date(i.startsAt), viewer.firm.timezone);
    const days = [...new Set(items.map(dayOf))].slice(0, COMING_DAYS);
    return items.filter((i) => days.includes(dayOf(i))).slice(0, COMING_MAX);
  });
}
