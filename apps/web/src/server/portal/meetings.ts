import "server-only";
import { callLinkIn, howItHappened, onCalendar, videoService, type MeetingEvent, type MeetingMedium, type MeetingState } from "@spector/core/meetings";
import { isPortalAddress } from "../intake";
import { call } from "../sql";
import { asServer, UUID } from "./client";

/*
 * The meetings a client's firm shows them in the portal (Meetings redesign R4): the name written for them, the time as
 * it is on the calendar now, who runs it, how to join when the firm said so, and its recaps. Never the firm's own title
 * or its notes.
 */

/** What the firm told them about a meeting. It's one of their updates, so it's seen as those are. */
export interface PortalRecap {
  id: string;
  body: string;
  sent_at: string;
  seen: boolean;
  by: string | null;
  /** Written once the meeting had begun: what came of it. Before that, it's something to read first. */
  after: boolean;
}

export interface PortalMeeting {
  /** The share's, not the meeting's. */
  id: string;
  title: string;
  client_id: string;
  matter: { id: string; name: string } | null;
  starts_at: string;
  ends_at: string;
  /** An all-day one's first day, and the day after its last. */
  days: { from: string; to: string } | null;
  state: MeetingState;
  /** "Zoom", "Phone", "In person"; null when nothing says. */
  how: string | null;
  /** Who runs it. */
  with: string;
  /** Only while it's still to come, or on. */
  video_url: string | null;
  /** The service that link is on: "Zoom", or "Video call". */
  service: string | null;
  location: string | null;
  /** The latest first. */
  recaps: PortalRecap[];
  /** What they're asked for on its matter that's still theirs to answer. */
  requests: string[];
}

type Row = Omit<PortalMeeting, "how" | "service" | "days" | "recaps"> & {
  medium: MeetingMedium | null;
  calendar: MeetingEvent | null;
  recaps: (Omit<PortalRecap, "after"> & { written_at: string })[];
};

/** Every meeting the signed-in person is shown, the latest first; none when nobody is signed in, or before the database knows of them. */
export async function portalMeetings(address: string, session: string | null): Promise<PortalMeeting[]> {
  if (!isPortalAddress(address) || !session) return [];
  const found = await asServer((q) => call<Row[] | null>(q, "public.portal_meetings($1, $2)", [address, session])).catch((err: { code?: string }) => {
    if (err.code === "42883") return null;
    throw err;
  });
  const now = new Date();
  return (found ?? [])
    .flatMap(({ medium, calendar, ...m }): PortalMeeting[] => {
      const at = onCalendar({ startsAt: m.starts_at, endsAt: m.ends_at, state: m.state }, calendar, now);
      if (!at) return [];
      const link = m.video_url ?? callLinkIn(m.location);
      const service = link && videoService(link);
      const over = at.state !== "scheduled" || Date.parse(at.endsAt) <= now.getTime();
      return [
        {
          ...m,
          starts_at: at.startsAt,
          ends_at: at.endsAt,
          days: at.days ?? null,
          state: at.state,
          // A phone call's follow-up that was given a link is on that link.
          how: service ?? howItHappened({ medium, videoUrl: null, location: m.location }),
          service,
          video_url: over ? null : link,
          // The link alone isn't a place.
          location: m.location === link ? null : m.location,
          recaps: m.recaps.map(({ written_at, ...r }) => ({ ...r, after: Date.parse(written_at) >= Date.parse(at.startsAt) })),
        },
      ];
    })
    .sort((a, b) => Date.parse(b.starts_at) - Date.parse(a.starts_at) || a.id.localeCompare(b.id));
}

/** For the portal's first page, which is whole without them: what's to sign and answer is there even when these can't be read. */
export async function portalMeetingsIfRead(address: string, session: string | null): Promise<PortalMeeting[]> {
  try {
    return await portalMeetings(address, session);
  } catch (err) {
    console.error("[portal] couldn't read the meetings a client is shown", err);
    return [];
  }
}

/** One of them, or null when it isn't theirs to see (any more). */
export async function portalMeeting(address: string, session: string | null, id: string): Promise<PortalMeeting | null> {
  if (!UUID.test(id)) return null;
  return (await portalMeetings(address, session)).find((m) => m.id === id.toLowerCase()) ?? null;
}
