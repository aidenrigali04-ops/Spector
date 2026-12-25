import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { portalPeople } from "@/server/portal/people";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * Who has the portal for a client, for its record, read as the signed-in person: a client they can't see has nobody.
 * With `matter`, who would see something new on that matter.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/portal/clients/[id]">) {
  const { id } = await ctx.params;
  try {
    return Response.json(await portalPeople(id, request.nextUrl.searchParams.get("matter")), { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read who has the client portal", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
