import "server-only";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * The firm's conflicts reviewer (O slice 6): who is asked, privately, whether a party added after a matter's
 * conflicts were cleared reopens the check. One of the firm's owners, admins or attorneys; owners and admins
 * choose. With none named, the firm's owners and admins are asked (the database decides, per matter).
 */

export interface ConflictsReviewerSetting {
  reviewerId: string | null;
  /** Who may be named: the firm's owners, admins and attorneys. */
  choices: { id: string; name: string }[];
  canEdit: boolean;
}

export const conflictsReviewer = cache(async (): Promise<ConflictsReviewerSetting> =>
  asViewer(async (q, viewer) => {
    const firm = await row<{ reviewer: string | null }>(q, "select conflicts_reviewer_id as reviewer from public.workspaces where id = $1", [viewer.firm.id]);
    const choices = await rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, coalesce(nullif(p.display_name, ''), p.email) as name
       from public.workspace_members wm join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 and wm.role in ('owner', 'admin', 'attorney')
       order by 2`,
      [viewer.firm.id],
    );
    return { reviewerId: firm?.reviewer ?? null, choices, canEdit: administers(viewer.role) };
  }),
);
