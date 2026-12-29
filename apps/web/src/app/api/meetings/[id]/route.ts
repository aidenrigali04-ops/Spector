import { unstable_rethrow } from "next/navigation";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { meetingGlance } from "@/server/meetings/glance";

/**
 * One meeting at a glance, for the preview, read as the signed-in person. One they can't open (a malformed id, a
 * matter they're kept from, another firm's) is a plain 404 that names nothing.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/meetings/[id]">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  try {
    const meeting = await meetingGlance(id);
    if (!meeting) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(meeting, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a meeting's preview", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
