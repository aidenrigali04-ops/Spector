import "server-only";
import { cache } from "react";
import { asViewer, rows } from "@/server/sql";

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
export const firmMembers = cache(async (): Promise<Member[]> =>
  asViewer(async (q, viewer) => {
    const members = await rows<{ id: string; name: string | null; email: string | null; role: string }>(
      q,
      `select m.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name, p.email, m.role::text as role
       from public.workspace_members m left join public.profiles p on p.id = m.user_id
       where m.workspace_id = $1`,
      [viewer.firm.id],
    );
    return members
      .map((m) => ({ id: m.id, name: m.name || "Former member", email: m.email, role: m.role }))
      .sort((a, b) => Number(b.id === viewer.id) - Number(a.id === viewer.id) || a.name.localeCompare(b.name));
  }),
);
