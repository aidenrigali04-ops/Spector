import { unstable_rethrow } from "next/navigation";
import { pickableClients } from "@/server/crm/clients";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/**
 * The client picker behind Create matter: { q } in, { clients } out. A POST, so the name someone is
 * looking for stays out of addresses and access logs.
 */
export async function POST(request: Request) {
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
