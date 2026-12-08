import { unstable_rethrow } from "next/navigation";
import { clientMatters } from "@/server/docs/queries";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * A client and its matters, for filing a document (Docs' "File it under"), read as the signed-in person. Anything
 * they can't see (a malformed id, a deleted client, another firm's, one behind a wall) is a plain 404.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/docs/clients/[id]/matters">) {
  const { id } = await ctx.params;
  try {
    const found = await clientMatters(id);
    if (!found) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(found, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a client's matters for filing", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
