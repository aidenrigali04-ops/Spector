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

const unique = (ids: (string | null)[]) => [...new Set(ids.filter((id): id is string => id !== null))];

/** Open tasks soonest due first (no due date last); completed ones latest first. */
export const listMyTasks = cache(async (state: "open" | "done"): Promise<MyTask[]> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const base = supabase
    .from("tasks")
    .select("id, title, notes, due_at, remind_at, completed_at, client_id, matter_id")
    .eq("workspace_id", viewer.firm.id)
    .eq("assignee_id", viewer.id)
    .is("deleted_at", null);
  const { data, error } = await (state === "open"
    ? base.is("completed_at", null).order("due_at", { ascending: true, nullsFirst: false }).order("created_at")
    : base.not("completed_at", "is", null).order("completed_at", { ascending: false }).limit(DONE_LIMIT));
  if (error) throw error;

  const clientIds = unique(data.map((t) => t.client_id));
  const matterIds = unique(data.map((t) => t.matter_id));
  const [clients, matters] = await Promise.all([
    clientIds.length ? supabase.from("clients").select("id, name").in("id", clientIds).is("deleted_at", null) : null,
    matterIds.length ? supabase.from("matters").select("id, number, name").in("id", matterIds) : null,
  ]);
  if (clients?.error) throw clients.error;
  if (matters?.error) throw matters.error;
  const client = new Map((clients?.data ?? []).map((c) => [c.id, c]));
  const matter = new Map((matters?.data ?? []).map((m) => [m.id, m]));

  return data
    .filter((t) => t.client_id === null || client.has(t.client_id))
    .map((t) => ({
      id: t.id,
      title: t.title,
      notes: t.notes,
      dueAt: t.due_at,
      remindAt: t.remind_at,
      completedAt: t.completed_at,
      client: t.client_id ? client.get(t.client_id)! : null,
      matter: t.matter_id ? (matter.get(t.matter_id) ?? null) : null,
    }));
});

/** Every matter of these clients, for a task sheet's About, by client. */
export async function mattersByClient(clientIds: string[]): Promise<Record<string, { id: string; number: string; name: string }[]>> {
  if (!clientIds.length) return {};
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase
    .from("matters")
    .select("id, number, name, client_id")
    .eq("workspace_id", viewer.firm.id)
    .in("client_id", clientIds)
    .order("number");
  if (error) throw error;
  const out: Record<string, { id: string; number: string; name: string }[]> = {};
  for (const m of data) (out[m.client_id] ??= []).push({ id: m.id, number: m.number, name: m.name });
  return out;
}
