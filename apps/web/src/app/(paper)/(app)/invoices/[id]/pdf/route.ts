import { unstable_rethrow } from "next/navigation";
import { readInvoiceOn } from "@/server/billing/invoice";
import { renderInvoicePdf, storedInvoicePdf } from "@/server/billing/pdf";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

const MISSING = { message: "This invoice wasn't found." };

/**
 * An invoice's PDF. A finalized invoice returns its stored file, the same bytes every time (stored now, if
 * finalizing couldn't store it); a draft is drawn as it stands, marked DRAFT. It is read as the member who asked:
 * an invoice they can't see is not found, exactly as a missing one. `?download=1` saves it instead of showing it.
 */
export async function GET(request: Request, { params }: RouteContext<"/invoices/[id]/pdf">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await params;
  try {
    const found = await asViewer(async (q, v) => {
      const invoice = await readInvoiceOn(q, v.firm.id, id);
      if (!invoice) return null;
      const bytes = invoice.status === "draft" ? await renderInvoicePdf(q, invoice) : await storedInvoicePdf(q, v.firm.id, invoice);
      return { bytes, name: `${invoice.number ?? "Draft invoice"}.pdf` };
    });
    if (!found) return Response.json(MISSING, { status: 404, headers: PRIVATE });
    const how = new URL(request.url).searchParams.get("download") === "1" ? "attachment" : "inline";
    return new Response(new Uint8Array(found.bytes), {
      headers: {
        ...PRIVATE,
        "Content-Type": "application/pdf",
        "Content-Length": String(found.bytes.length),
        "Content-Disposition": `${how}; filename="${found.name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"`,
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not produce an invoice's PDF", error);
    return Response.json({ message: "Couldn't produce the PDF. Try again." }, { status: 500, headers: PRIVATE });
  }
}
