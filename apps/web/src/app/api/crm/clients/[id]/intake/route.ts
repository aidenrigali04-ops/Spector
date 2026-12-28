import { unstable_rethrow } from "next/navigation";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { clientIntake } from "@/server/intake-links";

/** Whether the intake form can be sent to a client, and one that's waiting, for their page and its preview. */
export async function GET(_request: Request, ctx: RouteContext<"/api/crm/clients/[id]/intake">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  try {
    const intake = await clientIntake(id);
    if (!intake) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(intake, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a client's intake form", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
