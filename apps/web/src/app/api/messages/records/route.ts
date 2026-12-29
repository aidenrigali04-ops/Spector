import { unstable_rethrow } from "next/navigation";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { findRecords } from "@/server/messages/chips";

/** More than this is a sentence, and not a name. */
const NAME_AT_MOST = 80;

/**
 * What @ finds in the composer besides people, as the signed-in person: `{ q }`, what's typed after it, to
 * `{ found: [{ kind, id, title, detail }] }`. A POST, so the name someone is looking for stays out of addresses and logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { q } = ((await request.json().catch(() => null)) ?? {}) as { q?: unknown };
  if (typeof q !== "string" || q.length > NAME_AT_MOST) return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json({ found: await findRecords(q) }, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't look for what @ names", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
