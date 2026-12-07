import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@spector/db";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { serverEnv } from "@/lib/env";
import { supabaseConfig } from "@/lib/supabase-config";

/**
 * Supabase as the signed-in person: row-level security decides what they see. Make one per request.
 * Server Components can't write cookies, so a token refresh there is dropped; the proxy refreshes
 * the session before any page renders, and Server Actions and Route Handlers write cookies normally.
 */
export async function createSupabase() {
  const store = await cookies();
  // Everything after this is network work for this request. supabase-js also reads the clock to
  // check the session's expiry, which a prerender must not capture.
  await io();
  const { url, publishableKey } = supabaseConfig();
  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // A Server Component render: the proxy has already refreshed the session.
        }
      },
    },
  });
}

/**
 * Supabase as the server itself, past row-level security. Only for what the server writes on
 * someone's behalf (the AI work log, the audit log) and the seed. Never hand its results to a
 * browser without checking who is asking.
 */
export function createServiceSupabase() {
  const { url } = supabaseConfig();
  const secret = serverEnv().SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("SUPABASE_SECRET_KEY is not set (see .env.example).");
  return createClient<Database>(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
