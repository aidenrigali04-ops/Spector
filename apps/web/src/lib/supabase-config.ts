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

/** Stands in for this site while a path is read: `.invalid` is never anyone's host. */
const HERE = "http://specter.invalid";

/**
 * A path inside the app to return to after signing in; anything else is dropped for home. Read as
 * a browser reads it, which drops tabs and newlines and takes a backslash for "/": `/\t/host`, like
 * `//host`, is another site. The path comes back as the browser would send it.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(value, HERE);
  } catch {
    return "/";
  }
  const path = `${url.pathname}${url.search}${url.hash}`;
  // "/..//host" reads as the path "//host" here, which elsewhere is another site.
  if (url.origin !== HERE || path.startsWith("//")) return "/";
  if (path.startsWith("/sign-in") || path.startsWith("/auth/")) return "/";
  return path;
}
