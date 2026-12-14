import "server-only";
import { practiceChoices, type FirmProfile, type PracticeAreaId } from "@spector/core";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { cache } from "react";
import { asViewer, row } from "@/server/sql";
import { administers } from "@/server/viewer";

/*
 * The firm profile (Phase 1, Slice 1): the firm's name, time zone, size, states, practice areas, fee models and who
 * sees a new matter, from the firm's own row (20261224000600_firm_profile). Everyone at the firm reads it; owners
 * and admins change it (Settings → Firm).
 */

const SELECT = `select name, timezone, size, states, practice_areas as "practiceAreas", fee_models as "feeModels",
                       new_matter_access as "newMatterAccess"
                from public.workspaces where id = $1`;

/** The firm's profile as stored, or null when the reader can't see the firm. */
export async function firmProfileIn(q: Queryable, firmId: string): Promise<FirmProfile | null> {
  return row<FirmProfile>(q, SELECT, [firmId]);
}

/** The signed-in person's firm profile, whether they may change it, and their role. One read per request. */
export const firmProfile = cache(async (): Promise<{ profile: FirmProfile; canEdit: boolean; roleLabel: string }> =>
  asViewer(async (q, viewer) => {
    const profile = await firmProfileIn(q, viewer.firm.id);
    if (!profile) throw new Error("The firm's profile can't be read.");
    return { profile, canEdit: administers(viewer.role), roleLabel: viewer.roleLabel };
  }),
);

/** The profile's practice areas; none when the profile can't be read, so a choice list still works without them. */
export async function profileAreas(): Promise<PracticeAreaId[]> {
  try {
    return (await firmProfile()).profile.practiceAreas;
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read the firm's practice areas", err);
    return [];
  }
}

/** The practice areas a client or matter can be given: `inUse` (those on the firm's records) and the profile's. */
export async function withProfileAreas(inUse: readonly string[]): Promise<string[]> {
  return practiceChoices(inUse, await profileAreas());
}
