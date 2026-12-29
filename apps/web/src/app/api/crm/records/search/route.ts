import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { findRecords, UNANSWERED } from "@/server/crm/records";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

const Asked = z.object({
  q: z.string(),
  /** Only this matter's records. */
  matter: z.uuid().optional(),
  skip: z.number().int().min(0).max(10_000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

/**
 * Records by what their pages say, or by name: { q, matter?, skip?, limit? } in, what `searchRecords` answers out,
 * only from matters the person can open. A POST, so the words stay out of addresses and access logs.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const asked = Asked.safeParse(await request.json().catch(() => null));
  if (!asked.success) return Response.json({ error: "bad_request" }, { status: 400, headers: PRIVATE });
  const { q, matter, skip, limit } = asked.data;
  try {
    const found = await findRecords(q, { matterId: matter, skip, limit });
    if (typeof found === "string") return Response.json({ error: found }, { status: UNANSWERED[found], headers: PRIVATE });
    return Response.json(found, { headers: PRIVATE });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] A search of records failed", errorSummary(err));
    return Response.json({ error: "unavailable" }, { status: 500, headers: PRIVATE });
  }
}
