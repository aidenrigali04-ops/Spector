import { unstable_rethrow } from "next/navigation";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { findMeetings } from "@/server/meetings/search";

/**
 * The command palette's meeting search (⌘K): { q } in, { meetings } out, only what the person can read. A POST, so what
 * someone is looking for stays out of addresses and access logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const body: unknown = await request.json().catch(() => null);
  const q = body && typeof body === "object" && "q" in body ? body.q : undefined;
  if (typeof q !== "string") return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ meetings: await findMeetings(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The command palette's meeting search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
