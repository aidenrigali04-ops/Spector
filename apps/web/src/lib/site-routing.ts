/**
 * Where the workspace's home is (owner, 2026-12-22). `/` is only the landing page; signing in, finishing onboarding
 * and every Home link inside the app come here, and someone signed in who opens `/` is sent here. Browser-safe.
 */
export const HOME_PATH = "/dashboard";

/** The local session cookie (lib/session.ts SESSION_COOKIE; that module is server-only with node:crypto). */
const LOCAL_SESSION = "spector_session";

/** Supabase Auth's session cookie: `sb-<project>-auth-token`, split into `.0`, `.1`… when it's long. */
const SUPABASE_SESSION = /^sb-[a-z0-9-]+-auth-token(\.\d+)?$/i;

/**
 * Whether a browser looks signed in, from cookie names alone, so the landing page needs no database and stays static.
 * It authorizes nothing: a stale cookie just opens the workspace's own signed-out view.
 */
export function hasSessionCookie(names: readonly string[]): boolean {
  return names.some((n) => n === LOCAL_SESSION || SUPABASE_SESSION.test(n));
}
