import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { foundationOn } from "@/lib/member";
import { readDisputeFileOn } from "@/server/billing/disputes";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

/** A file the firm sent a client's bank with its answer, for whoever sees the invoice. */
export async function GET(_request: Request, ctx: RouteContext<"/invoices/dispute-files/[id]">) {
  if (!foundationOn(process.env)) return new Response(null, { status: 404 });
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404, headers: PRIVATE });
  try {
    const file = await asViewer((q) => readDisputeFileOn(q, id));
    if (!file) return new Response(null, { status: 404, headers: PRIVATE });
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        ...PRIVATE,
        "Content-Type": file.type,
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a dispute's file", err);
    return new Response(null, { status: 500, headers: PRIVATE });
  }
}
