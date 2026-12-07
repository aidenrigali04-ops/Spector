import "server-only";
import { cache } from "react";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

/** A member of the firm, as a menu or a mention lists them. */
export interface Member {
  id: string;
  name: string;
  email: string | null;
  role: string;
}

/**
 * Everyone in the signed-in person's firm: for the timeline's Colleague menu, @mentions and task
 * assignees. You first, then everyone else by name. One read per request.
 */
export const firmMembers = cache(async (): Promise<Member[]> => {
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const members = await supabase.from("workspace_members").select("user_id, role").eq("workspace_id", viewer.firm.id);
  if (members.error) throw members.error;
  const ids = members.data.map((m) => m.user_id);
  const profiles = ids.length ? await supabase.from("profiles").select("id, display_name, email").in("id", ids) : { data: [], error: null };
  if (profiles.error) throw profiles.error;

  const profileOf = new Map(profiles.data.map((p) => [p.id, p]));
  return members.data
    .map((m) => {
      const p = profileOf.get(m.user_id);
      return { id: m.user_id, name: p?.display_name || p?.email || "Former member", email: p?.email ?? null, role: m.role };
    })
    .sort((a, b) => Number(b.id === viewer.id) - Number(a.id === viewer.id) || a.name.localeCompare(b.name));
});
