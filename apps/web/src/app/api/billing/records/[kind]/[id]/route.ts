import { unstable_rethrow } from "next/navigation";
import { recordBilling } from "@/server/billing/record";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * A client's or a matter's billing, for its record's Billing section, read as the signed-in person: null for someone
 * who doesn't see billing, and for a record they can't open.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/billing/records/[kind]/[id]">) {
  const { kind, id } = await ctx.params;
  if (kind !== "client" && kind !== "matter") return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
  try {
    return Response.json(await recordBilling(kind, id), { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a record's billing", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
