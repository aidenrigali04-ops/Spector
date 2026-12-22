import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { foundationOn } from "@/lib/member";
import { readReceipt, RECEIPT_TYPES } from "@/server/billing/receipts";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer, row } from "@/server/sql";

/**
 * An expense's receipt, for whoever can read the expense: row-level security decides, then the file is read from
 * storage by its path (never one given by the browser).
 */
export async function GET(_request: Request, ctx: RouteContext<"/invoices/expenses/[id]/receipt">) {
  if (!foundationOn(process.env)) return new Response(null, { status: 404 });
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404, headers: PRIVATE });
  try {
    const found = await asViewer((q) => row<{ path: string | null }>(q, "select receipt_path as path from public.expenses where id = $1", [id]));
    if (!found?.path) return new Response(null, { status: 404, headers: PRIVATE });
    const bytes = await readReceipt(found.path);
    if (!bytes) return new Response(null, { status: 404, headers: PRIVATE });
    const ext = found.path.split(".").pop() ?? "";
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...PRIVATE,
        "Content-Type": RECEIPT_TYPES[ext] ?? "application/octet-stream",
        "Content-Disposition": `inline; filename="receipt.${ext}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not read a receipt", err);
    return new Response(null, { status: 500, headers: PRIVATE });
  }
}
