import { connection } from "next/server";
import { addressKey, clientIp } from "@/lib/auth-limits";
import { lawVolume, mayAsk } from "@/server/law-volumes";

/**
 * What one volume of a law report prints, page by page, for the free citation checker (S21): `/api/citations/f3d/925`.
 * The checker asks by volume and reads the citation in the visitor's browser, so this route never learns which case,
 * which page or whose brief. A printed volume doesn't change: it's kept at the edge for a month.
 */
const BOOK = /^[a-z0-9-]{1,60}$/;
const VOLUME = /^[1-9]\d{0,3}$/;
const KEEP = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=31536000";

const answer = (body: object, status: number, headers: Record<string, string>) =>
  Response.json(body, { status, headers: { "x-content-type-options": "nosniff", "x-robots-tag": "noindex", ...headers } });

export async function GET(request: Request, ctx: RouteContext<"/api/citations/[book]/[volume]">) {
  await connection();
  const { book, volume } = await ctx.params;
  if (!BOOK.test(book) || !VOLUME.test(volume)) return answer({ error: "not_found" }, 404, { "cache-control": "public, max-age=3600" });
  if (!mayAsk(addressKey(clientIp(request.headers, process.env)))) return answer({ error: "too_many" }, 429, { "cache-control": "no-store", "retry-after": "600" });

  const found = await lawVolume(book, Number(volume));
  if (found.ok) return answer(found.value, 200, { "cache-control": KEEP });
  // A volume Harvard doesn't have is a real answer, though it could be added; a source that didn't reply is not one.
  if (found.reason === "not_found" || found.reason === "unknown_reporter") return answer({ error: "not_found" }, 404, { "cache-control": "public, max-age=3600, s-maxage=86400" });
  return answer({ error: "unavailable" }, 503, { "cache-control": "no-store", "retry-after": "30" });
}
