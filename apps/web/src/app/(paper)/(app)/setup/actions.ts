"use server";

import { refresh } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { asViewer } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * The guided setup's two actions (Phase 1, Slice 3): record that setup was opened, and hide or show the checklist
 * on Home for the whole firm. Row-level security is the gate (owners and admins update the firm's row); the role
 * check up front words the refusal, since an update RLS filters out changes nothing and says nothing.
 */

export type SetupDone = { ok: true } | { ok: false; message: string };

const FORBIDDEN: SetupDone = { ok: false, message: "Only owners and admins set up the firm." };

async function update(sql: string, failure: string): Promise<SetupDone> {
  try {
    return await asViewer(async (q, viewer) => {
      if (!administers(viewer.role)) return FORBIDDEN;
      await q.query(sql, [viewer.firm.id]);
      return { ok: true } as const;
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error(`[spector] ${failure}`, err);
    return { ok: false, message: failure };
  }
}

/** Setup was opened: Home stops sending the owner to it. Keeps the first time. */
export async function startSetup(): Promise<SetupDone> {
  return update(
    "update public.workspaces set setup_started_at = now() where id = $1 and kind = 'org' and setup_started_at is null",
    "Couldn't record that setup was opened.",
  );
}

/** Hides the setup checklist from Home for everyone at the firm, or shows it again. */
export async function setChecklistHidden(hidden: boolean): Promise<SetupDone> {
  const done = await update(
    `update public.workspaces set setup_hidden_at = ${hidden ? "now()" : "null"} where id = $1 and kind = 'org'`,
    hidden ? "Couldn't hide the checklist. Try again." : "Couldn't show the checklist. Try again.",
  );
  if (done.ok) refresh();
  return done;
}
