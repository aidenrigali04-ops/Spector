import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { findArea, findState } from "@/components/site/find/areas";
import { authCookieOptions } from "@/lib/auth-cookies";
import { hasSessionCookie, HOME_PATH } from "@/lib/site-routing";

/**
 * Keeps a real sign-in fresh (@supabase/ssr's Next.js pattern): on each page or route request, Supabase Auth reads
 * the session cookies, refreshes an expired access token and writes the new cookies to both the request (so the
 * page sees them) and the response. Off, and a pass-through, unless real sign-in is on: the hosted database
 * (SPECTOR_DATABASE_URL) with the project URL and publishable key. It authorizes nothing: every page, route and
 * action checks the member itself (`currentMember`). The landing page at `/` waits for none of this; someone signed
 * in who opens it goes to their workspace.
 *
 * `/find-a-lawyer/<area>/<state>` is streamed, and a page that has begun can't say 404 any more. So an area or a state
 * there isn't is turned away here, by the lists alone.
 */
const PLACE = /^\/find-a-lawyer\/([^/]+)\/([^/]+)\/?$/;

export async function proxy(request: NextRequest) {
  const place = PLACE.exec(request.nextUrl.pathname);
  if (place && !(findArea(place[1]!) && findState(place[2]!))) return NextResponse.rewrite(new URL("/no-such-page", request.url));
  if (request.nextUrl.pathname === "/") {
    if (!hasSessionCookie(request.cookies.getAll().map((c) => c.name))) return NextResponse.next();
    // From the Host header: `request.url` says localhost even when the dev server listens on 127.0.0.1 only.
    const host = request.headers.get("host");
    return NextResponse.redirect(new URL(HOME_PATH, host ? `${request.nextUrl.protocol}//${host}` : request.url));
  }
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif)$).*)"],
};
