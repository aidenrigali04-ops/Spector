import "server-only";
import { asViewer, row, rows } from "@/server/sql";
import { NAME } from "./names";
import { isId } from "./write";

export interface TaskOptions {
  /** The client or matter a task made here goes on: the channel's. */
  record: { kind: "client" | "matter"; label: string } | null;
  /** Everyone in the firm, you first. Whoever a task is given to has to be able to open it (the database asks). */
  people: { id: string; name: string }[];
  /** Open tasks that could be linked: the record's, or your own when the channel has none. */
  open: { id: string; title: string; dueAt: string | null; owner: string }[];
}

/** What a task from this message can be. Null when it isn't the viewer's to read, or is a direct message. */
export async function taskOptions(messageId: string): Promise<TaskOptions | null> {
  if (!isId(messageId)) return null;
  return asViewer(async (q, viewer) => {
    const c = await row<{ clientId: string | null; matterId: string | null; client: string | null; matter: string | null }>(
      q,
      `select c.client_id as "clientId", c.matter_id as "matterId", cl.name as client, mt.name as matter
       from public.channel_messages m join public.channels c on c.id = m.channel_id
       left join public.clients cl on cl.id = c.client_id left join public.matters mt on mt.id = c.matter_id
       where m.id = $1 and m.workspace_id = $2 and c.kind not in ('dm', 'group_dm')`,
      [messageId, viewer.firm.id],
    );
    if (!c) return null;
    const people = await rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, ${NAME} as name from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 order by wm.user_id <> $2, 2`,
      [viewer.firm.id, viewer.id],
    );
    const on = c.matterId ? "t.matter_id = $2" : c.clientId ? "t.client_id = $2" : "t.assignee_id = $2";
    const open = await rows<TaskOptions["open"][number]>(
      q,
      `select t.id, t.title, t.due_at as "dueAt", ${NAME} as owner from public.tasks t left join public.profiles p on p.id = t.assignee_id
       where t.workspace_id = $1 and ${on} and t.completed_at is null and t.deleted_at is null
         and not exists (select 1 from public.message_tasks l where l.message_id = $3 and l.task_id = t.id)
       order by t.due_at nulls last, t.created_at desc limit 200`,
      [viewer.firm.id, c.matterId ?? c.clientId ?? viewer.id, messageId],
    );
    return { record: c.matterId ? { kind: "matter", label: c.matter! } : c.clientId ? { kind: "client", label: c.client! } : null, people, open };
  });
}
