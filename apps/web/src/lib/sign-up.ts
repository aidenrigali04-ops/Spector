import { localDbOn } from "./local-db";
import { supabaseAuthOn } from "./supabase-auth";

type Env = Record<string, string | undefined>;

/**
 * Whether this deployment takes new accounts (S2). Locally (PGlite, this computer) always: that is how sign-up is
 * tried before it goes live. With real sign-in only once the owner sets `SPECTOR_SIGN_UP=open`, after turning on
 * "Allow new users to sign up" in Supabase Auth: until both are on, a stranger's code would never arrive, so the
 * form stays hidden and invites stay the only way in.
 */
export function signUpOpen(env: Env): boolean {
  if (supabaseAuthOn(env)) return env.SPECTOR_SIGN_UP?.trim() === "open";
  return localDbOn(env);
}

/** Why someone is signing up: to claim a lawyer's page or a law student's, or just to use Spector. */
export type SignUpIntent = "claim" | "intern" | undefined;

/** The intent in a query or a form field; anything unknown is none. */
export function signUpIntent(raw: unknown): SignUpIntent {
  return raw === "claim" || raw === "intern" ? raw : undefined;
}

/** Where a new person goes after sign-up: onboarding, which remembers what they came for. */
export function onboardingPath(intent: SignUpIntent): string {
  return intent ? `/onboarding?intent=${intent}` : "/onboarding";
}
