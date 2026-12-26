import "server-only";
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
  /** Null when the client isn't shown the meeting. */
  share: { title: string; withPlace: boolean; by: string; at: string } | null;
  /** For the client and matter it's filed with now, the latest first. */
  recaps: MeetingRecap[];
}

/**
 * How a meeting is shared, as the signed-in person may see. Null when it can't be told: the panel leaves sharing out
 * (a new version is live a moment before its tables are).
 */
export async function meetingSharing(id: string): Promise<MeetingSharing | null> {
  if (!UUID.test(id)) return null;
  const { data, error } = await tryAsViewer((q, viewer) =>
    row<MeetingSharing>(
      q,
      `select
         case when e.video_url is not null and nullif(e.location, '') is not null then 'both'
           when e.video_url is not null then 'link' when nullif(e.location, '') is not null then 'location' end as place,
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
       from public.meeting_sessions s left join public.events e on e.id = s.event_id and e.deleted_at is null
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    ),
  );
  if (error) {
    if (error.code !== "42P01") console.error("[spector] Couldn't read how a meeting is shared", error);
    return null;
  }
  return data ?? null;
}
