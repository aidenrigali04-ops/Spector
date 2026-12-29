import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { findOnPages, UNANSWERED } from "@/server/crm/records";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const Asked = z.object({ record: z.uuid(), q: z.string(), page: z.number().int().min(1) });

/**
 * Where words are inside one record: { record, q, page } in; every page that has them, and where they are on that
 * page, out. A record the person can't open answers as one there isn't. A POST, as the search is.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const asked = Asked.safeParse(await request.json().catch(() => null));
  if (!asked.success) return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  const { record, q, page } = asked.data;
  try {
    const found = await findOnPages(record, q, page);
    if (typeof found === "string") return Response.json({ error: found }, { status: UNANSWERED[found], headers: PRIVATE });
    if (!found) return Response.json({ error: "not_found" }, { status: 404, headers: PRIVATE });
    return Response.json(found, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Finding words in a record failed", errorSummary(err));
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
