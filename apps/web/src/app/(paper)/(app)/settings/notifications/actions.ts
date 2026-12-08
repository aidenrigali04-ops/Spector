"use server";

import { z } from "zod";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings, Notifications (Slice 7, Task 43): what a person hears about, each kind on or off for them alone.
 * The row is theirs by row-level security (notification_preferences_own); the database's notify reads it.
 */

export type PreferenceSaved = { ok: boolean };

const Preference = z.object({ kind: z.enum(["mentions", "assignments", "follows"]), on: z.boolean() });

/** Turns one kind on or off. The first change makes the person's row, with the others still on. */
export async function savePreference(input: { kind: "mentions" | "assignments" | "follows"; on: boolean }): Promise<PreferenceSaved> {
  const parsed = Preference.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { kind, on } = parsed.data;
  // A session that has run out goes to sign-in: tryAsViewer lets that through.
  const { error } = await tryAsViewer((q, viewer) =>
    // kind is one of three column names, checked above.
    q.query(
      `insert into public.notification_preferences (workspace_id, mentions, assignments, follows)
       values ($1, ${kind === "mentions" ? "$2" : "true"}, ${kind === "assignments" ? "$2" : "true"}, ${kind === "follows" ? "$2" : "true"})
       on conflict (workspace_id, user_id) do update set ${kind} = excluded.${kind}`,
      [viewer.firm.id, on],
    ),
  );
  if (error) console.error("[spector] Could not save a notification preference", error);
  return { ok: !error };
}
