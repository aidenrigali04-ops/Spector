"use server";

import { parseFirmProfile, type FirmProfile, type FirmProfileField } from "@spector/core";
import { refresh } from "next/cache";
import { firmProfileIn } from "@/server/firm-profile";
import { tryAsViewer } from "@/server/sql";

/*
 * Settings, Firm (Phase 1, Slice 1): owners and admins change the firm's profile. The database decides who may
 * (workspaces_update_admin) and what each field may hold (20261224000600_firm_profile); this explains a refusal
 * and writes only the fields the person changed, so two admins editing different fields keep both changes.
 */

export type FirmProfileSaved =
  | { ok: true; profile: FirmProfile }
  | { ok: false; reason: "invalid"; message: string; errors: Partial<Record<FirmProfileField, string>> }
  | { ok: false; reason: "forbidden" | "failed"; message: string };

const FORBIDDEN: FirmProfileSaved = { ok: false, reason: "forbidden", message: "Only owners and admins can change the firm's profile." };
const FAILED: FirmProfileSaved = { ok: false, reason: "failed", message: "Couldn't save the profile. Try again." };

/** Each field's column on the firm's row. */
const COLUMNS: Record<FirmProfileField, string> = {
  name: "name",
  timezone: "timezone",
  size: "size",
  states: "states",
  practiceAreas: "practice_areas",
  feeModels: "fee_models",
  newMatterAccess: "new_matter_access",
};
const FIELDS = Object.keys(COLUMNS) as FirmProfileField[];

/**
 * Saves the profile. `seen` is the profile as the page showed it: only fields that differ from it are written.
 * Without a readable `seen`, every field is.
 */
export async function saveFirmProfile(input: { profile: unknown; seen: unknown }): Promise<FirmProfileSaved> {
  const parsed = parseFirmProfile(input?.profile);
  if (!parsed.ok) return { ok: false, reason: "invalid", message: "Check the fields marked below.", errors: parsed.errors };
  const next = parsed.profile;
  const seen = parseFirmProfile(input?.seen);
  const changed = FIELDS.filter((f) => !seen.ok || JSON.stringify(seen.profile[f]) !== JSON.stringify(next[f]));

  const { data, error } = await tryAsViewer(async (q, viewer) => {
    let written = false;
    if (changed.length > 0) {
      // Column names come from COLUMNS, never from the request.
      const sets = changed.map((f, i) => `${COLUMNS[f]} = $${i + 2}`).join(", ");
      const r = await q.query(`update public.workspaces set ${sets} where id = $1 returning id`, [
        viewer.firm.id,
        ...changed.map((f) => next[f]),
      ]);
      // The firm's row is there for every member to read, so no row updated means the policy refused it.
      if (r.rows.length === 0) return { forbidden: true as const };
      written = true;
    }
    return { written, profile: await firmProfileIn(q, viewer.firm.id) };
  });

  if (error) {
    if (error.code === "42501") return FORBIDDEN;
    console.error("[spector] Couldn't save the firm profile", error);
    return FAILED;
  }
  if ("forbidden" in data) return FORBIDDEN;
  if (!data.profile) return FAILED;
  if (data.written) refresh();
  return { ok: true, profile: data.profile };
}

export type ReviewerSaved = { ok: true } | { ok: false; message: string };

/** Names the firm's conflicts reviewer, or no one (`null`). The database checks who may choose and who may be chosen. */
export async function saveConflictsReviewer(reviewerId: string | null): Promise<ReviewerSaved> {
  if (reviewerId !== null && !/^[0-9a-f-]{36}$/i.test(reviewerId)) return { ok: false, message: "Choose someone from the list." };
  const { data, error } = await tryAsViewer(async (q, viewer) => {
    const r = await q.query("update public.workspaces set conflicts_reviewer_id = $2 where id = $1 returning id", [viewer.firm.id, reviewerId]);
    return r.rows.length > 0;
  });
  if (error) {
    if (error.code === "42501") return { ok: false, message: "Only owners and admins choose the conflicts reviewer." };
    if (error.code === "23514") return { ok: false, message: "The conflicts reviewer is one of the firm's owners, admins or attorneys." };
    console.error("[spector] Couldn't save the conflicts reviewer", error);
    return { ok: false, message: "Couldn't save. Try again." };
  }
  if (!data) return { ok: false, message: "Only owners and admins choose the conflicts reviewer." };
  refresh();
  return { ok: true };
}
