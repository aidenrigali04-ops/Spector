import "server-only";
import type { Database } from "@specter/db";
import { isAuthSessionMissingError, type AuthError, type SupabaseClient } from "@supabase/supabase-js";
import type { SignInState } from "./state";

const DEAD_SESSION = new Set(["user_not_found", "session_not_found", "session_expired", "bad_jwt", "insufficient_aal"]);

/**
 * The session can't be used any more: the person was removed from Specter, or the session was
 * revoked or ran out. Signing in starts again from the email step.
 */
export function isDeadSession(error: AuthError): boolean {
  return isAuthSessionMissingError(error) || DEAD_SESSION.has(error.code ?? "");
}

/** After the first factor: the authenticator code if one is set up, otherwise setting one up. */
export async function factorStep(supabase: SupabaseClient<Database>): Promise<SignInState> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) {
    if (isDeadSession(error)) return { step: "email" };
    throw error;
  }
  const verified = data.totp[0];
  return verified ? { step: "totp", factorId: verified.id } : { step: "setup" };
}
