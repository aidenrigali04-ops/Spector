/**
 * Where Supabase is and the key browsers may hold. No `server-only` here: the proxy imports it, and
 * the proxy isn't built for React Server Components, where `server-only` resolves.
 */
export function supabaseConfig(): { url: string; publishableKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error(
      "Supabase isn't configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in apps/web/.env.local (see .env.example).",
    );
  }
  return { url, publishableKey };
}

/** A path inside the app to return to after signing in. Anything else (another site, `//host`) is dropped. */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  if (value.startsWith("/sign-in") || value.startsWith("/auth/")) return "/";
  return value;
}
