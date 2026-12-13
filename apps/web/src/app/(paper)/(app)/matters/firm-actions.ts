"use server";

import {
  addToTeam,
  isUuid,
  LAST_LEAD_COPY,
  removeFromTeam,
  setMatterAccess,
  type TeamChange,
} from "@spector/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormState } from "@/components/firm/form-bits";
import { firmContext } from "@/lib/firm";

export type { FormState };

/**
 * The matter screens' writes. Each runs as the signed-in member; the database decides who may do what.
 * A matter the member can't manage, can't read, or that doesn't exist all get the same answer.
 */

const CANT_CHANGE = "You can't change this matter.";
const Id = z.string().refine(isUuid);
const Access = z.enum(["open", "team", "walled"]);

/** Maps a team or access change to the form's answer, and refreshes the matter's page when it took. */
function answer(matterId: string, change: TeamChange): FormState {
  if (change === "last_lead") return { error: LAST_LEAD_COPY };
  if (change !== "ok") return { error: CANT_CHANGE };
  revalidatePath(`/matters/${matterId}`, "layout");
  return undefined;
}

const AccessChange = z.object({ matterId: Id, access: Access });
const TeamMove = z.object({ matterId: Id, userId: Id });

export async function setAccessAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = AccessChange.safeParse({
    matterId: data.get("matterId"),
    access: data.get("access"),
  });
  if (!parsed.success) return { error: CANT_CHANGE };
  return answer(
    parsed.data.matterId,
    await setMatterAccess(db, member, parsed.data.matterId, parsed.data.access),
  );
}

export async function addToTeamAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = TeamMove.safeParse({ matterId: data.get("matterId"), userId: data.get("userId") });
  if (!parsed.success) return { error: CANT_CHANGE };
  return answer(
    parsed.data.matterId,
    await addToTeam(db, member, parsed.data.matterId, parsed.data.userId),
  );
}

export async function removeFromTeamAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  const parsed = TeamMove.safeParse({ matterId: data.get("matterId"), userId: data.get("userId") });
  if (!parsed.success) return { error: CANT_CHANGE };
  return answer(
    parsed.data.matterId,
    await removeFromTeam(db, member, parsed.data.matterId, parsed.data.userId),
  );
}
