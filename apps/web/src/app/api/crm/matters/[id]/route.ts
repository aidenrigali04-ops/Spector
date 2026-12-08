import { unstable_rethrow } from "next/navigation";
import { getMatterSummary } from "@/server/crm/matters";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/**
 * One matter's summary, for the preview beside Matters, read as the signed-in person. Anything they
 * can't see (a malformed id, a deleted matter, another firm's) is a plain 404 that names nothing.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/crm/matters/[id]">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  try {
    const summary = await getMatterSummary(id);
    if (!summary) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(summary, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a matter's summary", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
