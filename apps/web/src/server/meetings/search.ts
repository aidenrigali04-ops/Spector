import "server-only";
import { meetingTerms, type MeetingState } from "@spector/core/meetings";
import { rows, tryAsViewer, asViewer } from "@/server/sql";

/*
 * Finding meetings (redesign R5): Meetings' own lists and search, and ⌘K's. The database looks at the words first and
 * at who may read each meeting after (`private.meetings_in`), so it's quick in a firm with years of them.
 */

/** Which meetings: a folder of Meetings as it's called there, or 'all' of them. */
export interface MeetingsIn {
  folder: "home" | "all" | "shared" | "mine" | "unfiled" | "matter";
  matterId?: string;
  /** What's searched for; null for the whole folder. */
  q: string | null;
  /** The ones whose title has all the words before those whose notes do. */
  titlesFirst?: boolean;
  take: number;
}

/** The meetings the person can open, the newest first. Null until the database has the migration that finds them this way. */
export async function meetingsIn({ folder, matterId, q, titlesFirst = false, take }: MeetingsIn): Promise<{ id: string; byTitle: boolean }[] | null> {
  const { data, error } = await tryAsViewer((db, viewer) =>
    rows<{ id: string; byTitle: boolean }>(db, `select id, by_title as "byTitle" from private.meetings_in($1, $2, $3, $4::text[], $5, $6)`, [
      viewer.firm.id,
      folder,
      matterId ?? null,
      q === null ? null : meetingTerms(q),
      titlesFirst,
      take,
    ]),
  );
  if (error && error.code !== "42883") throw new Error(`Couldn't look for meetings: ${error.message}`);
  return data;
}

/** A meeting as ⌘K lists it. */
export interface FoundMeeting {
  id: string;
  title: string;
  /** "Dec 18 · Contract dispute", and "in the notes" when it isn't the title that has the words. */
  detail: string;
  /** It's called what was typed; otherwise only its notes say it. */
  byTitle: boolean;
}

const FOUND = 5;

/** ⌘K's meetings: the ones called what's typed, then the ones whose notes say it, among those the person can read. */
export async function findMeetings(q: string): Promise<FoundMeeting[]> {
  if (!meetingTerms(q).length) return [];
  const found = await meetingsIn({ folder: "all", q, titlesFirst: true, take: FOUND });
  if (!found?.length) return [];
  const said = new Map(found.map((m, i) => [m.id, { ...m, i }]));
  return asViewer(async (db, viewer) => {
    const list = await rows<{ id: string; title: string; startsAt: string; state: MeetingState; place: string | null }>(
      db,
      `select s.id, s.title, s.starts_at as "startsAt", s.state, coalesce(m.name, c.name) as place
       from public.meeting_sessions s
       left join public.matters m on m.id = s.matter_id
       left join public.clients c on c.id = s.client_id
       where s.workspace_id = $1 and s.id = any($2::uuid[])`,
      [viewer.firm.id, found.map((m) => m.id)],
    );
    return list
      .sort((a, b) => said.get(a.id)!.i - said.get(b.id)!.i)
      .map(({ id, title, startsAt, state, place }) => ({
        id,
        title,
        byTitle: said.get(id)!.byTitle,
        detail: [day(startsAt, viewer.firm.timezone), place, state === "canceled" && "Canceled", !said.get(id)!.byTitle && "in the notes"].filter(Boolean).join(" · "),
      }));
  });
}

/** "Dec 18", with the year when it isn't this one. */
function day(startsAt: string, timeZone: string): string {
  const year = (at: Date) => at.toLocaleDateString("en-US", { year: "numeric", timeZone });
  const at = new Date(startsAt);
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone, ...(year(at) !== year(new Date()) && { year: "numeric" }) });
}
