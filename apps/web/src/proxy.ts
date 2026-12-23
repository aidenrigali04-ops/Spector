import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions } from "@/lib/auth-cookies";

/**
 * Keeps a real sign-in fresh (@supabase/ssr's Next.js pattern): on each page or route request, Supabase Auth reads
 * the session cookies, refreshes an expired access token and writes the new cookies to both the request (so the
 * page sees them) and the response. Off, and a pass-through, unless real sign-in is on: the hosted database
 * (SPECTOR_DATABASE_URL) with the project URL and publishable key. It authorizes nothing: every page, route and
 * action checks the member itself (`currentMember`). The landing page at `/` is the same for everyone, so it waits
 * for none of this.
 */
export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/") return NextResponse.next();
  const env = process.env;
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!env.SPECTOR_DATABASE_URL?.trim() || !url || !key) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions(env),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(toSet, headers) {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
        for (const [name, value] of Object.entries(headers ?? {})) response.headers.set(name, value);
      },
    },
  });
  // Verifies the token and refreshes it when it has expired; must run before the response is returned.
  await supabase.auth.getClaims();
  return response;
}

export const config = {
  // Not for build output, images or icons.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
