import { unstable_rethrow } from "next/navigation";
import { recordDocuments } from "@/server/docs/record-queries";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * A client's or a matter's documents, for its record's Documents section, read as the signed-in person. A record
 * they can't see has none.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/docs/records/[kind]/[id]">) {
  const { kind, id } = await ctx.params;
  if (kind !== "client" && kind !== "matter")
    return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
  try {
    return Response.json(await recordDocuments(kind, id), { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a record's documents", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
