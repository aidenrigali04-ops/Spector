import "server-only";
import { cache } from "react";
import { asViewer, row } from "@/server/sql";
import { administers } from "@/server/viewer";

/**
 * Whether the signed-in person's account was made only for a public page and could start the workspace's free trial
 * (S13, 20261224005790_experience_and_trial). False for everyone else: their trial began with the workspace.
 */
export const canStartTrial = cache(async (): Promise<boolean> =>
  asViewer(async (q, viewer) => {
    if (!administers(viewer.role)) return false;
    const r = await row<{ only: boolean }>(q, "select profile_only as only from public.workspaces where id = $1", [viewer.firm.id]);
    return r?.only ?? false;
  }),
);
