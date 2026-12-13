import { unstable_rethrow } from "next/navigation";
import { refuseVisitor } from "@/server/crm/route-guard";
import {
  documentChipOn,
  memberChipOn,
  type DocumentChip,
  type MemberChip,
} from "@/server/docs/mentions";
import { tryAsViewer } from "@/server/sql";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };
const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/**
 * What a chip to a document or a colleague shows in the preview, read as the signed-in person. Anything they
 * can't open (a document in the trash or behind a wall, another firm's, someone who isn't in the firm, an id that
 * isn't one) is the same plain 404, which names nothing. A visitor is asked to sign in, as the record previews'
 * routes ask. Chips to clients and matters open those previews, from /api/crm.
 */
export async function GET(request: Request, ctx: RouteContext<"/api/docs/mentions/[kind]/[id]">) {
  if (request.headers.get("sec-fetch-site") === "cross-site")
    return answer({ error: "forbidden" }, 403);
  try {
    const refused = await refuseVisitor();
    if (refused) return refused;
    const { kind, id } = await ctx.params;
    if (kind !== "document" && kind !== "person") return answer({ error: "not_found" }, 404);
    const { data, error } = await tryAsViewer(
      (q, viewer): Promise<DocumentChip | MemberChip | null> =>
        kind === "document" ? documentChipOn(q, viewer, id) : memberChipOn(q, viewer, id),
    );
    if (error) {
      console.error("[spector] Could not read what a chip opens", error);
      return answer({ error: "unavailable" }, 500);
    }
    if (!data) return answer({ error: "not_found" }, 404);
    return answer(data);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read what a chip opens", err);
    return answer({ error: "unavailable" }, 500);
  }
}
