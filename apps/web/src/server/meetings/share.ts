import "server-only";
import { callLinkIn, onCalendar, type MeetingEvent, type MeetingState } from "@spector/core/meetings";
import { row, tryAsViewer } from "@/server/sql";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/*
 * What a meeting's client sees of it in their portal (Meetings redesign R4), as its panel shows it to the firm: the
 * name it goes by there, and the recaps written for them, with where each stands.
 */

export interface MeetingRecap {
  id: string;
  body: string;
  status: "draft" | "held" | "sent" | "delivered" | "failed";
  /** When it was read, or sent; before that, when it was written. */
  at: string;
  by: string;
}

export interface MeetingSharing {
  /** What the event gives them to join by, or go to: null when it has neither. */
  place: "link" | "location" | "both" | null;
  /** When the client is told it is, by Calendar as it stands. Null when its series no longer has that time: they aren't shown it. */
  when: { startsAt: string; endsAt: string; state: MeetingState } | null;
  /** Null when the client isn't shown the meeting. */
  share: { title: string; withPlace: boolean; by: string; at: string } | null;
  /** For the client and matter it's filed with now, the latest first. */
  recaps: MeetingRecap[];
}

type Row = Omit<MeetingSharing, "place" | "when"> & {
  startsAt: string;
  endsAt: string;
  state: MeetingState;
  event: (MeetingEvent & { video_url: string | null; location: string | null }) | null;
};

/**
 * How a meeting is shared, as the signed-in person may see. Null when it can't be told: the panel leaves sharing out
 * (a new version is live a moment before its tables are).
 */
export async function meetingSharing(id: string): Promise<MeetingSharing | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await tryAsViewer((q, viewer) =>
    row<Row>(
      q,
      `select to_json(s.starts_at) as "startsAt", to_json(s.ends_at) as "endsAt", s.state, private.meeting_on_calendar(s) as event,
         (select json_build_object('title', h.title, 'withPlace', h.with_place, 'at', h.shared_at,
                   'by', coalesce(nullif(p.display_name, ''), p.email, 'Former member'))
            from public.meeting_shares h left join public.profiles p on p.id = h.shared_by
           where h.meeting_id = s.id and h.ended_at is null) as share,
         (select coalesce(json_agg(json_build_object('id', u.id, 'body', u.body, 'status', u.status,
                   'at', coalesce(u.delivered_at, u.sent_at, u.created_at),
                   'by', coalesce(nullif(p.display_name, ''), p.email, 'Former member')) order by u.created_at desc, u.id), '[]')
            from public.meeting_recaps c join public.client_updates u on u.id = c.update_id
            left join public.profiles p on p.id = u.created_by
           where c.meeting_id = s.id and u.deleted_at is null and u.client_id = s.client_id and u.matter_id is not distinct from s.matter_id) as recaps
       from public.meeting_sessions s
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    ),
  );
  if (error) {
    if (!["42P01", "42883"].includes(error.code ?? "")) console.error("[spector] Couldn't read how a meeting is shared", error);
    return null;
  }
  if (!data) return null;
  const { startsAt, endsAt, state, event, share, recaps } = data;
  const link = event?.video_url ?? callLinkIn(event?.location ?? null);
  const somewhere = event?.location && event.location !== link;
  return {
    place: link ? (somewhere ? "both" : "link") : somewhere ? "location" : null,
    when: onCalendar({ startsAt, endsAt, state }, event, new Date()),
    share,
    recaps,
  };
}
