import { parseEventSearch } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { searchEvents } from "@/server/calendar/search";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/**
 * The calendar's search: the words and filters in, what's coming up and what's past out, only what the person can
 * open. A POST, so the name someone is looking for stays out of addresses and access logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null || Array.isArray(body)) return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  try {
    return Response.json(await searchEvents(parseEventSearch(body)), { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] The calendar's search failed", err);
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
