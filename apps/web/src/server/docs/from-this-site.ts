import "server-only";

/**
 * Whether a request was sent by the app's own pages: not marked cross-site by the browser, and its origin (when it
 * names one) the host the request was sent to, as Next checks a server action's. Not `nextUrl.origin`, which
 * `next dev -H 127.0.0.1` calls localhost while the page is open at 127.0.0.1. Docs' routes that change something
 * (a save, a lease) ask it first.
 */
export function fromThisSite(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
