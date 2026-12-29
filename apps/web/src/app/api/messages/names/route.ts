import { unstable_rethrow } from "next/navigation";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { searchNames } from "@/server/messages/search";

/** Who is at the signed-in person's firm, and every channel they may open, by name (`SearchNames`). */
export async function GET() {
  const refused = await refuseVisitor();
  if (refused) return refused;
  try {
    return Response.json(await searchNames(), { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't read the firm's names", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
