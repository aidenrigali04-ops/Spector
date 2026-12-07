import "server-only";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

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

/** Ids go in the address, which servers cap at a few kilobytes: 100 at a time stays under 4. */
const ID_BATCH = 100;

/** Open tasks soonest due first (no due date last); completed ones latest first. */
export const listMyTasks = cache(async (state: "open" | "done"): Promise<MyTask[]> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  // The client and matter come with each task, however many clients the tasks are on.
  const base = supabase
    .from("tasks")
    .select(
      "id, title, notes, due_at, remind_at, completed_at, client_id, client:clients!tasks_client_id_workspace_id_fkey(id, name, deleted_at), matter:matters!tasks_matter_id_workspace_id_fkey(id, number, name)",
    )
    .eq("workspace_id", viewer.firm.id)
    .eq("assignee_id", viewer.id)
    .is("deleted_at", null);
  const { data, error } = await (state === "open"
    ? base.is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }).order("created_at")
    : base.not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(DONE_LIMIT));
  if (error) throw error;

  return data
    .filter((t) => t.client_id === null || (t.client !== null && t.client.deleted_at === null))
    .map((t) => ({
      id: t.id,
      title: t.title,
      notes: t.notes,
      dueAt: t.due_at,
      remindAt: t.remind_at,
      completedAt: t.completed_at,
      client: t.client ? { id: t.client.id, name: t.client.name } : null,
      matter: t.matter ? { id: t.matter.id, number: t.matter.number, name: t.matter.name } : null,
    }));
});

/** Every matter of these clients, for a task sheet's About, by client. */
export async function mattersByClient(clientIds: string[]): Promise<Record<string, { id: string; number: string; name: string }[]>> {
  if (!clientIds.length) return {};
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const batches = Array.from({ length: Math.ceil(clientIds.length / ID_BATCH) }, (_, i) => clientIds.slice(i * ID_BATCH, (i + 1) * ID_BATCH));
  const read = await Promise.all(
    batches.map((ids) => supabase.from("matters").select("id, number, name, client_id").eq("workspace_id", viewer.firm.id).in("client_id", ids).order("number")),
  );
  // A client is in one batch, so each one's matters stay in number order.
  const out: Record<string, { id: string; number: string; name: string }[]> = {};
  for (const { data, error } of read) {
    if (error) throw error;
    for (const m of data) (out[m.client_id] ??= []).push({ id: m.id, number: m.number, name: m.name });
  }
  return out;
}
