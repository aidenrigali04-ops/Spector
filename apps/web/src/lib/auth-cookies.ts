/**
 * Options for Supabase Auth's session cookies, in place of @supabase/ssr's defaults (readable by page script, sent
 * over http). Nothing in the browser reads them (there is no browser Supabase client), so they are httpOnly; secure
 * on a deployed server; sameSite lax so the emailed link's redirect still carries them. No `server-only` here:
 * proxy.ts uses it too.
 */
export function authCookieOptions(env: Record<string, string | undefined>): { httpOnly: true; secure: boolean; sameSite: "lax" } {
  return { httpOnly: true, secure: env.NODE_ENV === "production" || Boolean(env.VERCEL), sameSite: "lax" };
}
