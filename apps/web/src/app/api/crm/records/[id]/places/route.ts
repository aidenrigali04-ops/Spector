import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { firmContext } from "@/lib/firm";
import { pagePlaces } from "@/server/crm/record-places";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const Asked = z.object({ id: z.uuid(), page: z.coerce.number().int().min(1).max(3000) });

/**
 * Where the words of a record's page stand on its image: `?page=4` in, `PagePlaces` out. The page is shown without
 * waiting for it, since the original is read again for it. A record the person can't open answers as one there isn't,
 * and so does a page that has no such places.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/crm/records/[id]/places">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const asked = Asked.safeParse({ id: (await ctx.params).id, page: new URL(request.url).searchParams.get("page") });
  if (!asked.success) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
  try {
    const { db, member } = await firmContext();
    const places = await pagePlaces(db, member, asked.data.id, asked.data.page, request.signal);
    if (!places) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(places, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    // They went on to another page.
    if (!request.signal.aborted) console.error("[spector] Couldn't place a page's words", errorSummary(err));
    return Response.json({ error: "unavailable" }, { status: 503, headers: PRIVATE });
  }
}
