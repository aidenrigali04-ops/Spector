import { unstable_rethrow } from "next/navigation";
import { searchConflicts } from "@/server/crm/conflicts";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * The conflict search behind Create client: { q } in, { hits } out. A POST, so the name a firm is
 * checking stays out of addresses and access logs.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const q = body && typeof body === "object" && "q" in body ? body.q : undefined;
  if (typeof q !== "string") return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ hits: await searchConflicts(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The conflict search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
