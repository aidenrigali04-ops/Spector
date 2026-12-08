import { unstable_rethrow } from "next/navigation";
import { getClientSummary } from "@/server/crm/client-record";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * One client's summary, for the preview beside the clients index, read as the signed-in person.
 * Anything they can't see (a malformed id, a deleted client, another firm's) is a plain 404 that
 * names nothing.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/crm/clients/[id]">) {
  const { id } = await ctx.params;
  try {
    const summary = await getClientSummary(id);
    if (!summary) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(summary, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a client's summary", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
