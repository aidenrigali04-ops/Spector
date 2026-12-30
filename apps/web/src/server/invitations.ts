import "server-only";
import { myInvitations, pausedFirm as pausedFirmOf, type LinkKind, type MyInvitations } from "@spector/db";
import { cache } from "react";
import { connection } from "next/server";
import { firmDbFromEnv } from "@/lib/db";
import { localDbOn } from "@/lib/local-db";
import { currentMember } from "@/lib/member";
import { localOnboardingUserId } from "@/lib/onboarding";
import { signedInUserId, supabaseAuthOn } from "@/lib/supabase-auth";

type Env = Record<string, string | undefined>;

/** Whoever is signed in, in a firm or not: an invitation is theirs either way. */
export async function invitedPerson(env: Env = process.env): Promise<string | null> {
  if (supabaseAuthOn(env)) return signedInUserId(env);
  if (!localDbOn(env)) return null;
  return (await currentMember())?.userId ?? localOnboardingUserId(env);
}

/**
 * The invitations of whoever is signed in, or null when nobody is, or they can't be read: no page waits on them, and a
 * database without them yet (20261229000112) has none to show.
 */
export const invitationsNow = cache(async (): Promise<MyInvitations | null> => {
  await connection();
  try {
    const person = await invitedPerson();
    const db = person ? await firmDbFromEnv(process.env) : null;
    return person && db ? await myInvitations(db, person) : null;
  } catch (err) {
    console.error("[spector] Reading invitations failed", err instanceof Error ? err.message : err);
    return null;
  }
});

/**
 * The firm a link without a sign-in belongs to, while its workspace is set aside: its page says so instead of "not found".
 * Asked only once the page has found nothing. Null when it can't be read, so the page says what it did before.
 */
export async function pausedFirm(kind: LinkKind, key: string): Promise<string | null> {
  try {
    const db = await firmDbFromEnv(process.env);
    return db ? await pausedFirmOf(db, kind, key) : null;
  } catch (err) {
    console.error("[spector] Asking whether a link is paused failed", err instanceof Error ? err.message : err);
    return null;
  }
}
