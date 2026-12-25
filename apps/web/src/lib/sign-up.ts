import { localDbOn } from "./local-db";
import { supabaseAuthOn } from "./supabase-auth";

type Env = Record<string, string | undefined>;

/**
 * Whether this deployment takes new accounts (S2). With real sign-in only once the owner sets `SPECTOR_SIGN_UP=open`,
 * after turning on "Allow new users to sign up" in Supabase Auth: until both are on, a stranger's code would never
 * arrive, so /sign-up says it isn't open and invites stay the only way in. The page is only the notice: sign-up's
 * actions and onboarding (which makes a workspace) each refuse too. Locally (PGlite, this computer) it's open, to try
 * sign-up before it goes live; `SPECTOR_SIGN_UP=closed` shows the page people see until then.
 */
export function signUpOpen(env: Env): boolean {
  const asked = env.SPECTOR_SIGN_UP?.trim();
  return supabaseAuthOn(env) ? asked === "open" : localDbOn(env) && asked !== "closed";
}

export * from "./sign-up-intent";
