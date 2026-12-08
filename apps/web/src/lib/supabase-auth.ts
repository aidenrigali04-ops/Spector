import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { authCookieOptions } from "./auth-cookies";
import { hostedDbAsked } from "./env";

type Env = Record<string, string | undefined>;

/**
 * Real sign-in (Supabase Auth, an emailed one-time code or link) is on exactly when the hosted firm database is:
 * the people it signs in are that database's users. The local "sign in as" is never on at the same time.
 */
export function supabaseAuthOn(env: Env): boolean {
  return hostedDbAsked(env);
}

/** The project URL and publishable key, or null when either is missing (sign-in then signs no one in). */
export function supabaseAuthKeys(env: Env): { url: string; key: string } | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

/**
 * Supabase Auth for this request, reading and writing its session cookies; null when real sign-in is off or
 * not configured. A Server Component cannot set cookies: the write is skipped there, and proxy.ts refreshes the
 * session on the next request (as @supabase/ssr's Next.js pattern does).
 */
export async function supabaseForRequest(env: Env = process.env): Promise<SupabaseClient | null> {
  const keys = supabaseAuthOn(env) ? supabaseAuthKeys(env) : null;
  if (!keys) return null;
  const jar = await cookies();
  // Request-time only: Supabase's client reads the clock as it loads the session, which cacheComponents refuses
  // while prerendering (production: "Route /matters ... unstable value Date.now()", 2026-12-07).
  await connection();
  return createServerClient(keys.url, keys.key, {
    cookieOptions: authCookieOptions(env),
    cookies: {
      getAll: () => jar.getAll(),
      setAll(toSet) {
        try {
          for (const { name, value, options } of toSet) jar.set(name, value, options);
        } catch {
          // A Server Component render: proxy.ts writes refreshed cookies instead.
        }
      },
    },
  });
}

/**
 * Supabase Auth for one sign-in call, keeping nothing: no cookies, no storage, no refresh. A session it gets lives
 * only in this object (so a password check leaves nothing behind once it is revoked), and the code step copies one
 * into the request's cookies itself (`supabaseForRequest(...).auth.setSession`).
 *
 * With a secret key (`SUPABASE_SECRET_KEY`, `sb_secret_...`) it also forwards the visitor's address in
 * `Sb-Forwarded-For`, so Supabase's per-address limits count the visitor, not this server (Supabase honours the header
 * only with a secret key, and only once "IP address forwarding" is on in its rate-limit settings). Without one it
 * uses the publishable key and forwards nothing. Null when real sign-in is off or not configured.
 */
export function supabaseAuthCall(env: Env, ip: string): SupabaseClient | null {
  const keys = supabaseAuthOn(env) ? supabaseAuthKeys(env) : null;
  if (!keys) return null;
  const secret = env.SUPABASE_SECRET_KEY?.trim();
  const forward = secret?.startsWith("sb_secret_") && ip !== "local" && ip !== "unknown";
  return createClient(keys.url, forward ? secret! : keys.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(forward ? { global: { headers: { "sb-forwarded-for": ip } } } : {}),
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The signed-in person's auth user id, from a verified session (`getClaims` checks the token's signature and
 * expiry), or null.
 */
export async function signedInUserId(env: Env = process.env): Promise<string | null> {
  const supabase = await supabaseForRequest(env);
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  return !error && typeof sub === "string" && UUID.test(sub) ? sub : null;
}

/**
 * Supabase Auth's admin API (inviting, deleting an invited account), with the server's secret key
 * (`SUPABASE_SECRET_KEY`, `sb_secret_...`), keeping nothing. Null when real sign-in is off or there is no secret key:
 * the team screen then says invites aren't set up. Server-only, like this module; never sent to a browser.
 */
export function supabaseAdmin(env: Env = process.env): SupabaseClient | null {
  const keys = supabaseAuthOn(env) ? supabaseAuthKeys(env) : null;
  const secret = env.SUPABASE_SECRET_KEY?.trim();
  if (!keys || !secret?.startsWith("sb_secret_")) return null;
  return createClient(keys.url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
