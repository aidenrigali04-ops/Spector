import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { devSignInAs, isSignedIn } from "@/lib/dev-sign-in";
import { safeNext, supabaseConfig } from "@/lib/supabase-config";

/** Pages a signed-out person may open. Everything else needs a full sign-in. */
const OPEN = ["/sign-in", "/auth/", "/no-firm"];

/**
 * Runs before every page: refreshes the Supabase session so pages read a current one, and sends
 * anyone without a full sign-in (both factors) to /sign-in. This is the optimistic check; every
 * page and action checks again on the server, next to the data.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, publishableKey } = supabaseConfig();
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  // Validates the token (and refreshes it when due) before anything renders.
  const { data } = await supabase.auth.getClaims();
  const signedIn = isSignedIn(data?.claims?.aal);
  // Local development may skip signing in altogether (lib/dev-sign-in.ts).
  const signInPage = devSignInAs() ? "/auth/dev" : "/sign-in";
  const { pathname, search } = request.nextUrl;
  const open = OPEN.some((p) => pathname === p || pathname.startsWith(p));

  // Keep any refreshed session cookies on an answer other than the page itself.
  const answer = (other: NextResponse) => {
    for (const cookie of response.cookies.getAll()) other.cookies.set(cookie);
    other.headers.set("Cache-Control", "private, no-store");
    return other;
  };
  const redirectTo = (target: URL) => answer(NextResponse.redirect(target));

  if (!open && !signedIn) {
    // The app's own API answers in JSON: a sign-in page would read as a broken response.
    if (pathname.startsWith("/api/")) return answer(NextResponse.json({ error: "signed_out" }, { status: 401 }));
    const target = new URL(signInPage, request.url);
    if (pathname !== "/") target.searchParams.set("next", `${pathname}${search}`);
    return redirectTo(target);
  }
  if (pathname === "/sign-in" && (signedIn || signInPage !== "/sign-in")) {
    const next = safeNext(request.nextUrl.searchParams.get("next"));
    const target = new URL(signedIn ? next : signInPage, request.url);
    if (!signedIn && next !== "/") target.searchParams.set("next", next);
    return redirectTo(target);
  }
  return response;
}

export const config = {
  matcher: [
    // Everything except Next's assets, the health check and static files.
    "/((?!_next/static|_next/image|api/health|favicon.ico|icon.svg|apple-icon|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|woff2?)$).*)",
  ],
};
