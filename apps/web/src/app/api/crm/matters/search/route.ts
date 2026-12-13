import { unstable_rethrow } from "next/navigation";
import { findMatters } from "@/server/crm/matters";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/**
 * The command palette's matter search (⌘K): { q } in, { matters } out, only what the person can read. A POST,
 * so the name someone is looking for stays out of addresses and access logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const body: unknown = await request.json().catch(() => null);
  const q = body && typeof body === "object" && "q" in body ? body.q : undefined;
  if (typeof q !== "string") return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ matters: await findMatters(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The command palette's matter search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
