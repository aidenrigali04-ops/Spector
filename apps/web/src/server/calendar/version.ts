import "server-only";
import type { Queryable } from "@spector/db";
import { row } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * M2 Calendar, slice 6: the stamp an open calendar compares to know something changed, so a colleague's change
 * appears without a reload. The firm's events, guests and answers (calendar_version), and the person's own tasks,
 * which Calendar shows and Clients changes.
 */
export async function calendarVersion(q: Queryable, viewer: Pick<Viewer, "id" | "firm">): Promise<string> {
  const r = await row<{ v: string }>(
    q,
    `select coalesce(public.calendar_version($1), '') || ':' ||
       (select count(*) || ':' || coalesce(max(t.updated_at)::text, '') from public.tasks t where t.workspace_id = $1 and t.assignee_id = $2) as v`,
    [viewer.firm.id, viewer.id],
  );
  return r?.v ?? "";
}
