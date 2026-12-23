import "server-only";
import { personWithoutFirm, type NewPerson } from "@spector/db";
import { cookies, headers } from "next/headers";
import { firmDbFromEnv } from "./db";
import { localDataDir, localDbFromEnv } from "./local-db";
import { currentMember, localSignInAllowed, signedIn } from "./member";
import { openToken, sessionSecret, signToken } from "./session";
import { signUpOpen } from "./sign-up";
import { signedInUserId, supabaseAuthOn } from "./supabase-auth";

/*
 * S2: who is onboarding. Between sign-up and their first firm a person has an account and no firm, so the app's
 * own session (which names a firm) can't hold them yet:
 * - with real sign-in, Supabase's session is theirs from the emailed code on, and they are "no firm" until onboarding
 *   makes one;
 * - locally (PGlite, this computer only) a signed cookie names the account for a day, and onboarding's last step
 *   swaps it for the usual session.
 */

type Env = Record<string, string | undefined>;

export const ONBOARDING_COOKIE = "spector_onboarding";
const ONBOARDING_SECONDS = 24 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Where onboarding stands for this browser: nobody, someone already in a firm, a person to onboard, or closed. Closed
 * is anyone else while sign-up is (`signUpOpen`): onboarding makes a new workspace, which is what's closed, so an
 * account with no firm waits for its firm to add it, as /sign-in and /sign-up tell them.
 */
export type OnboardingState =
  | { kind: "signed-out" }
  | { kind: "member" }
  | { kind: "closed" }
  | { kind: "person"; person: NewPerson; mode: "hosted" | "local" };

/** Local only: remembers the account just made on this computer until onboarding finishes. */
export async function startLocalOnboarding(env: Env, userId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const token = signToken({ typ: "onboarding", uid: userId, exp: now + ONBOARDING_SECONDS }, sessionSecret(env, localDataDir(env)));
  (await cookies()).set(ONBOARDING_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: ONBOARDING_SECONDS });
}

/** The account the local onboarding cookie names, if it is signed, unexpired and well formed. */
export async function localOnboardingUserId(env: Env): Promise<string | null> {
  const claims = openToken((await cookies()).get(ONBOARDING_COOKIE)?.value, sessionSecret(env, localDataDir(env)));
  if (claims?.typ !== "onboarding" || typeof claims.uid !== "string" || !UUID.test(claims.uid)) return null;
  if (typeof claims.exp !== "number" || claims.exp <= Math.floor(Date.now() / 1000)) return null;
  return claims.uid;
}

export async function endLocalOnboarding(): Promise<void> {
  (await cookies()).delete(ONBOARDING_COOKIE);
}

/** This request's onboarding state. Request-time (it reads cookies). */
export async function onboardingState(env: Env = process.env): Promise<OnboardingState> {
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env);
    if (state.kind === "member") return { kind: "member" };
    if (state.kind === "signed-out") return { kind: "signed-out" };
    if (!signUpOpen(env)) return { kind: "closed" };
    const userId = await signedInUserId(env);
    const db = await firmDbFromEnv(env);
    const person = userId && db ? await personWithoutFirm(db, userId) : null;
    return person ? { kind: "person", person, mode: "hosted" } : { kind: "signed-out" };
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) return { kind: "signed-out" };
  if (await currentMember()) return { kind: "member" };
  if (!signUpOpen(env)) return { kind: "closed" };
  const userId = await localOnboardingUserId(env);
  const db = userId ? await localDbFromEnv(env) : null;
  const person = userId && db ? await personWithoutFirm(db, userId) : null;
  return person ? { kind: "person", person, mode: "local" } : { kind: "signed-out" };
}
