import "server-only";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";

/*
 * My tasks: what's assigned to the signed-in person on any client, open or done, with the client
 * and matter each is about. A task on a deleted client is left out until the client is restored.
 */

export interface MyTask {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  completedAt: string | null;
  client: { id: string; name: string } | null;
  matter: { id: string; number: string; name: string } | null;
}

/** How many completed tasks My tasks shows: the latest. */
const DONE_LIMIT = 100;

/** Open tasks soonest due first (no due date last); completed ones latest first. */
export const listMyTasks = cache(async (state: "open" | "done"): Promise<MyTask[]> => {
  const data = await asViewer((q, viewer) =>
    rows<{
      id: string;
      title: string;
      notes: string | null;
      due_at: string | null;
      remind_at: string | null;
      completed_at: string | null;
      client_id: string | null;
      client_name: string | null;
      client_deleted: boolean | null;
      matter_id: string | null;
      matter_number: string | null;
      matter_name: string | null;
      matter_deleted: boolean;
    }>(
      q,
      `select t.id, t.title, t.notes, t.due_at, t.remind_at, t.completed_at, t.client_id,
              c.name as client_name, c.deleted_at is not null as client_deleted,
              m.id as matter_id, m.number as matter_number, m.name as matter_name, coalesce(m.deleted_at is not null, false) as matter_deleted
       from public.tasks t
       left join public.clients c on c.id = t.client_id and c.workspace_id = t.workspace_id
       left join public.matters m on m.id = t.matter_id and m.workspace_id = t.workspace_id
       where t.workspace_id = $1 and t.assignee_id = $2 and t.deleted_at is null and ${
         state === "open"
           ? "t.completed_at is null order by t.due_at asc nulls last, t.created_at"
           : `t.completed_at is not null order by t.completed_at desc limit ${DONE_LIMIT}`
       }`,
      [viewer.firm.id, viewer.id],
    ),
  );
  // A task on a deleted client or matter (or a client the reader can't see) waits until it's back.
  return data
    .filter((t) => (t.client_id === null || (t.client_name !== null && !t.client_deleted)) && !t.matter_deleted)
    .map((t) => ({
      id: t.id,
      title: t.title,
      notes: t.notes,
      dueAt: t.due_at,
      remindAt: t.remind_at,
      completedAt: t.completed_at,
      client: t.client_id && t.client_name ? { id: t.client_id, name: t.client_name } : null,
      matter: t.matter_id && t.matter_number ? { id: t.matter_id, number: t.matter_number, name: t.matter_name ?? "" } : null,
    }));
});

/** Every matter of these clients, for a task sheet's About, by client. */
export async function mattersByClient(clientIds: string[]): Promise<Record<string, { id: string; number: string; name: string }[]>> {
  if (!clientIds.length) return {};
  const data = await asViewer((q, viewer) =>
    rows<{ id: string; number: string; name: string; client_id: string }>(
      q,
      "select id, number, name, client_id from public.matters where workspace_id = $1 and client_id = any($2::uuid[]) and deleted_at is null order by number",
      [viewer.firm.id, clientIds],
    ),
  );
  const out: Record<string, { id: string; number: string; name: string }[]> = {};
  for (const m of data) (out[m.client_id] ??= []).push({ id: m.id, number: m.number, name: m.name });
  return out;
}
