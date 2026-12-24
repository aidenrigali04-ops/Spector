"use server";

import { z } from "zod";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings, Notifications (Slice 7, Task 43): what a person hears about, each kind on or off for them alone.
 * The row is theirs by row-level security (notification_preferences_own); the database's notify reads it.
 */

export type PreferenceSaved = { ok: boolean };

const KINDS = ["mentions", "assignments", "follows", "agreements", "requests"] as const;
const Preference = z.object({ kind: z.enum(KINDS), on: z.boolean() });

/** Turns one kind on or off. The first change makes the person's row, with the others still on. */
export async function savePreference(input: { kind: (typeof KINDS)[number]; on: boolean }): Promise<PreferenceSaved> {
  const parsed = Preference.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { kind, on } = parsed.data;
  // A session that has run out goes to sign-in: tryAsViewer lets that through.
  const { error } = await tryAsViewer((q, viewer) =>
    // kind is one of KINDS, each a column, checked above; the others are on until turned off.
    q.query(
      `insert into public.notification_preferences (workspace_id, ${kind})
       values ($1, $2)
       on conflict (workspace_id, user_id) do update set ${kind} = excluded.${kind}`,
      [viewer.firm.id, on],
    ),
  );
  if (error) console.error("[spector] Could not save a notification preference", error);
  return { ok: !error };
}
