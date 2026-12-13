import { unstable_rethrow } from "next/navigation";
import { pickableClients } from "@/server/crm/clients";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/**
 * The client picker behind Create matter: { q } in, { clients } out. A POST, so the name someone is
 * looking for stays out of addresses and access logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const body: unknown = await request.json().catch(() => null);
  const q = body && typeof body === "object" && "q" in body ? body.q : undefined;
  if (typeof q !== "string") return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ clients: await pickableClients(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The client picker's search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
