"use server";

import { unstable_rethrow } from "next/navigation";
import { asViewer } from "@/server/sql";
import { administers } from "@/server/viewer";

export type SetupDone = { ok: true } | { ok: false; message: string };

/**
 * Setup was opened: Home stops sending the owner to it (Phase 1, Slice 3). Keeps the first time. Row-level security
 * is the gate (owners and admins update the firm's row); the role check up front words the refusal, since an update
 * RLS filters out changes nothing and says nothing.
 */
export async function startSetup(): Promise<SetupDone> {
  try {
    return await asViewer(async (q, viewer) => {
      if (!administers(viewer.role)) return { ok: false, message: "Only owners and admins set up the firm." } as const;
      await q.query(
        "update public.workspaces set setup_started_at = now() where id = $1 and kind = 'org' and setup_started_at is null",
        [viewer.firm.id],
      );
      return { ok: true } as const;
    });
  } catch (err) {
    unstable_rethrow(err);
    const message = "Couldn't record that setup was opened.";
    console.error(`[spector] ${message}`, err);
    return { ok: false, message };
  }
}
