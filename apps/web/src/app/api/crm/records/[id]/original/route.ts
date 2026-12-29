import { getRecord } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { errorSummary } from "@/lib/error-summary";
import { evidenceStore } from "@/lib/evidence-storage";
import { firmContext } from "@/lib/firm";
import { recordFileName } from "@/lib/record-files";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";

/** Long enough for the browser to follow it, too short to be worth passing on. */
const LINK_SECONDS = 60;
const gone = () => new Response("This record was removed, or you no longer have access to it.", { status: 404, headers: PRIVATE });

/**
 * A record's original, as the firm received it, to save. Whoever can open the record is sent on to a short-lived link
 * storage signs, under the record's name; its bytes don't pass through here.
 */
export async function GET(_request: Request, ctx: RouteContext<"/api/crm/records/[id]/original">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return gone();
  try {
    const { db, member } = await firmContext();
    const record = await getRecord(db, member, id);
    // Removed, it can be put back for a while; until then it's nobody's to save.
    const store = record && !record.removedAt && evidenceStore();
    if (!store) return gone();
    const link = await store.signRead(record.storagePath, LINK_SECONDS, recordFileName(record.name, record.type));
    return new Response(null, { status: 302, headers: { ...PRIVATE, Location: link } });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Couldn't hand over a record's original", errorSummary(err));
    return new Response("This record can't be downloaded right now. Try again.", { status: 500, headers: PRIVATE });
  }
}
