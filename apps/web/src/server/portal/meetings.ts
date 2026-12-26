import "server-only";
import { howItHappened, type MeetingMedium, type MeetingState } from "@spector/core/meetings";
import { isPortalAddress } from "../intake";
import { call } from "../sql";
import { asServer, UUID } from "./client";

/*
 * The meetings a client's firm shows them in the portal (Meetings redesign R4): the name written for them, the time as
 * it is now, who runs it, how to join when the firm said so, and its recaps. Never the firm's own title or its notes.
 */

/** What the firm told them about a meeting. It's one of their updates, so it's seen as those are. */
export interface PortalRecap {
  id: string;
  body: string;
  sent_at: string;
  seen: boolean;
  by: string | null;
}

export interface PortalMeeting {
  /** The share's, not the meeting's. */
  id: string;
  title: string;
  client_id: string;
  matter: { id: string; name: string } | null;
  starts_at: string;
  ends_at: string;
  state: MeetingState;
  /** "Zoom", "Phone", "In person"; null when nothing says. */
  how: string | null;
  /** Who runs it. */
  with: string;
  /** Only while it's still to come, or on. */
  video_url: string | null;
  location: string | null;
  /** The latest first. */
  recaps: PortalRecap[];
  /** What they're asked for on its matter that's still theirs to answer. */
  requests: string[];
}

type Row = Omit<PortalMeeting, "how"> & { medium: MeetingMedium | null };

/** Every meeting the signed-in person is shown, the latest first; none when nobody is signed in, or before the database knows of them. */
export async function portalMeetings(address: string, session: string | null): Promise<PortalMeeting[]> {
  if (!isPortalAddress(address) || !session) return [];
  const found = await asServer((q) => call<Row[] | null>(q, "public.portal_meetings($1, $2)", [address, session])).catch((err: { code?: string }) => {
    if (err.code === "42883") return null;
    throw err;
  });
  const now = Date.now();
  return (found ?? []).map(({ medium, ...m }) => {
    const over = m.state !== "scheduled" || Date.parse(m.ends_at) <= now;
    return { ...m, how: howItHappened({ medium, videoUrl: m.video_url, location: m.location }), video_url: over ? null : m.video_url };
  });
}

/** One of them, or null when it isn't theirs to see (any more). */
export async function portalMeeting(address: string, session: string | null, id: string): Promise<PortalMeeting | null> {
  if (!UUID.test(id)) return null;
  return (await portalMeetings(address, session)).find((m) => m.id === id.toLowerCase()) ?? null;
}
