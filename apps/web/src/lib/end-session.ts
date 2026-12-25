import "server-only";
import { recordSession } from "@spector/db";
import { cookies, headers } from "next/headers";
import { firmDbFromEnv } from "./db";
import { localDbFromEnv } from "./local-db";
import { currentMember, localSignInAllowed, signedIn } from "./member";
import { ONBOARDING_COOKIE } from "./onboarding";
import { SESSION_COOKIE } from "./session";
import { supabaseAuthOn, supabaseForRequest } from "./supabase-auth";

/**
 * Records the sign-out and ends this browser's session (Supabase's, or the local cookie). False when local sign-in
 * isn't allowed here, so there is no local session to end. Used by the signOut action and POST /auth/sign-out.
 */
export async function endSession(): Promise<boolean> {
  const env = process.env;
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env).catch(() => null);
    if (state?.kind === "member") {
      const db = await firmDbFromEnv(env);
      if (db) await recordSession(db, state.member, "signed_out").catch(() => undefined);
    }
    await (await supabaseForRequest(env))?.auth.signOut();
    return true;
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) return false;
  const member = await currentMember();
  const db = await localDbFromEnv(env);
  if (member && db) await recordSession(db, member, "signed_out");
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  // Someone part-way through onboarding (S2) signs out too: the account stays, unfinished, for next time.
  jar.delete(ONBOARDING_COOKIE);
  return true;
}
