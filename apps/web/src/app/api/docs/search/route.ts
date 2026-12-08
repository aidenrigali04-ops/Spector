import { unstable_rethrow } from "next/navigation";
import { searchDocuments } from "@/server/docs/record-queries";

/** Private to the person who asked: no shared cache may keep it. */
const PRIVATE = { "Cache-Control": "private, no-store" };

/** ⌘K's documents: { q } in, { docs } out. A POST, so what someone is looking for stays out of addresses and logs. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const q = body && typeof body === "object" && "q" in body ? body.q : undefined;
  if (typeof q !== "string")
    return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ docs: await searchDocuments(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The palette's document search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
