/**
 * Local development without signing in: when SPECTER_DEV_SIGN_IN_AS names a seeded person, every
 * visitor is that person, with no email code and no authenticator. Only under `next dev`, outside
 * production, against a Supabase on this machine; anywhere else it returns null and the real
 * two-step sign-in applies. No `server-only` here: the proxy imports it.
 */
export function devSignInAs(): string | null {
  const email = process.env.SPECTER_DEV_SIGN_IN_AS?.trim();
  if (!email) return null;
  if (process.env.NODE_ENV !== "development" || process.env.SPECTER_ENV === "production") return null;
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(supabase)) return null;
  return email.toLowerCase();
}

/** A session counts as signed in: both factors normally, the first alone with the dev bypass. */
export function isSignedIn(aal: unknown): boolean {
  return aal === "aal2" || (aal === "aal1" && devSignInAs() !== null);
}
