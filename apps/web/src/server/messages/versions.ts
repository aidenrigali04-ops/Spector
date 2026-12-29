import "server-only";
import type { MessageBody, MessageRecord } from "@spector/core/messages";
import { asViewer, rows } from "@/server/sql";
import { recordsIn } from "./chips";

/** What a message said, and since when, until it was edited. */
export interface Version {
  body: MessageBody;
  text: string;
  at: string;
  records: MessageRecord[] | null;
}

/** What a message said before, the latest first. Its author, and the firm's owners and admins, may read it. */
export async function earlierVersions(messageId: string): Promise<Version[]> {
  return asViewer((q, viewer) =>
    rows<Version>(
      q,
      `select e.body, e.body_text as text, coalesce(lag(e.replaced_at) over (order by e.replaced_at, e.id), m.created_at) as at,
              ${recordsIn("e.body")} as records
       from public.message_edits e join public.channel_messages m on m.id = e.message_id
       where e.message_id = $1 and e.workspace_id = $2 and m.deleted_at is null
       order by e.replaced_at desc, e.id desc`,
      [messageId, viewer.firm.id],
    ),
  );
}
