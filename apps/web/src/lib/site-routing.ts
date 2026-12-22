/**
 * Who `/` is for (S1, owner 2026-12-21): a visitor gets the landing page, anyone signed in gets their workspace.
 * The proxy decides from cookie names alone, without opening the database, so the landing page stays a static page
 * served from the edge. A stale cookie just means the workspace's own signed-out view, which links to sign-in.
 */
/** The local session cookie (lib/session.ts SESSION_COOKIE; that module is server-only with node:crypto). */
const LOCAL_SESSION = "spector_session";

/** Supabase Auth's session cookie: `sb-<project>-auth-token`, split into `.0`, `.1`… when it's long. */
const SUPABASE_SESSION = /^sb-[a-z0-9-]+-auth-token(\.\d+)?$/i;

export function hasSessionCookie(names: readonly string[]): boolean {
  return names.some((n) => n === LOCAL_SESSION || SUPABASE_SESSION.test(n));
}

/** Where the landing page lives inside the app; `/` is rewritten to it for visitors, and its canonical URL is `/`. */
export const LANDING_PATH = "/welcome";
