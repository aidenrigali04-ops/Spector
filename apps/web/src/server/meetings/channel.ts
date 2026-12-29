import "server-only";
import { CAN_POST, NAME } from "@/server/messages/names";
import { asViewer, row } from "@/server/sql";

/** The channel of what a meeting is filed under: its matter's, or its client's when it has no matter. */
export interface MeetingChannel {
  id: string;
  name: string;
  archived: boolean;
  canPost: boolean;
  /** The meeting comes from a private event: its link opens for the people on that, not for everyone in the channel. */
  onlyItsPeople: boolean;
  /** The last time its link was posted there. */
  posted: { by: string; at: string; messageId: string } | null;
}

/** Null when the meeting, or its channel, isn't there for whoever asks, or it isn't filed. */
export async function channelOfMeeting(id: string): Promise<MeetingChannel | null> {
  return asViewer(async (q, viewer) => {
    const c = await row<Omit<MeetingChannel, "posted">>(
      q,
      `select c.id, c.name, c.archived_at is not null as archived, ${CAN_POST} as "canPost", coalesce(ev.visibility = 'private', false) as "onlyItsPeople"
       from public.meeting_sessions s
       join public.channels c on c.workspace_id = s.workspace_id
         and case when s.matter_id is not null then c.matter_id = s.matter_id else c.client_id = s.client_id end
       left join public.events ev on ev.id = s.event_id
       where s.id = $1 and s.workspace_id = $2`,
      [id, viewer.firm.id],
    );
    if (!c) return null;
    const posted = await row<{ by: string; at: string; messageId: string }>(
      q,
      `select ${NAME} as by, m.created_at as at, m.id as "messageId"
       from public.channel_messages m left join public.profiles p on p.id = m.author_id
       where m.channel_id = $1 and m.kind = 'message' and m.deleted_at is null
         and m.created_at >= (select s.created_at from public.meeting_sessions s where s.id = $2)
         and strpos(m.body_text, '/meetings/' || $2::text) > 0
       order by m.created_at desc limit 1`,
      [c.id, id],
    );
    return { ...c, posted: posted ?? null };
  });
}
