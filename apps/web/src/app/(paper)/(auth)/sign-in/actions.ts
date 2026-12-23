"use server";

import { firmsOf, isSeedPerson, memberOf, recordSession, SEED } from "@spector/db";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { checkStoreFor, checkStoreFromEnv, moveVisitorChecks } from "@/lib/check-store";
import { localDataDir, localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed } from "@/lib/member";
import {
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
  SESSION_MAX_AGE_SECONDS,
  sessionSecret,
  signSession,
} from "@/lib/session";
import { endSession } from "@/lib/end-session";
import { memberPath, signUpIntent, type SignUpIntent } from "@/lib/sign-up";
import { clearVisitor, currentVisitor } from "@/lib/visitor";

type Env = Record<string, string | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Local "Sign in as": the seeded people and anyone who signed up on this computer, only here. Never with real sign-in. */
export async function signInAs(userId: string, intent?: SignUpIntent): Promise<void> {
  const env = process.env;
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  if (typeof userId !== "string" || !UUID.test(userId)) throw new Error("Only the people listed can sign in here.");
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  // A seeded person at the seeded firm, or someone who signed up on this computer (S2) at their own firm.
  const member = isSeedPerson(userId) ? await memberOf(db, userId, SEED.firmId) : ((await firmsOf(db, userId))[0] ?? null);
  if (!member && !isSeedPerson(userId)) throw new Error("Only the people listed can sign in here.");
  if (!member) throw new Error("That person is no longer at the firm.");

  await recordSession(db, member, "signed_in");
  const now = Math.floor(Date.now() / 1000);
  const token = signSession(
    { uid: member.userId, fid: member.firmId, iat: now, exp: now + SESSION_MAX_AGE_SECONDS },
    sessionSecret(env, localDataDir(env)),
  );
  (await cookies()).set(SESSION_COOKIE, token, SESSION_COOKIE_OPTIONS);
  await claimVisitorChecks(env, member);
  redirect(memberPath(signUpIntent(intent)));
}

/**
 * The checks this browser ran signed out move to the member who just signed in, then the visitor cookie
 * goes. With the firm database (always, for a member here) they leave the local store for the firm's, under
 * the member and unfiled, once (`moveVisitorChecks`); a store that is the same for both (no firm store)
 * re-owns them in one statement, as before. Only the visitor its signed cookie names: a forged or expired
 * one claims nothing. If a store can't be written, the cookie stays so the next sign-in tries again (what
 * already moved is never moved twice).
 */
async function claimVisitorChecks(
  env: Env,
  member: { userId: string; firmId: string },
): Promise<void> {
  const visitor = await currentVisitor(env);
  if (visitor) {
    try {
      const local = checkStoreFromEnv(env);
      const firm = await checkStoreFor(env, member);
      if (local && firm && firm !== local) {
        // Each check moves on its own; if any failed, the cookie stays so a later sign-in tries those again.
        if ((await moveVisitorChecks(local, firm, visitor)).failed > 0) return;
      } else await local?.reown(visitor, member.userId);
    } catch {
      return;
    }
  }
  await clearVisitor();
}

/** Signs out: records it, ends the session (Supabase's, or the local cookie) and goes to /sign-in. */
export async function signOut(): Promise<void> {
  if (!(await endSession())) notFound();
  redirect("/sign-in");
}
