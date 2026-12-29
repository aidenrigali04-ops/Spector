import { unstable_rethrow } from "next/navigation";
import { readCreditNotesOn } from "@/server/billing/credit-notes";
import { readInvoiceOn } from "@/server/billing/invoice";
import { storedCreditNotePdf } from "@/server/billing/pdf";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

const MISSING = { message: "This credit note wasn't found." };

/**
 * A credit note's PDF: its stored file, the same bytes every time (stored now, if issuing couldn't store it). It is
 * read as the member who asked: one they can't see is not found, exactly as a missing one. `?download=1` saves it.
 */
export async function GET(request: Request, { params }: RouteContext<"/invoices/[id]/credit-notes/[noteId]/pdf">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id, noteId } = await params;
  try {
    const found = await asViewer(async (q, v) => {
      const invoice = await readInvoiceOn(q, v.firm.id, id);
      const note = invoice ? (await readCreditNotesOn(q, invoice.id)).find((n) => n.id === noteId) : undefined;
      return invoice && note ? { bytes: await storedCreditNotePdf(q, v.firm.id, invoice, note), name: `${note.number}.pdf` } : null;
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
    console.error("[spector] Could not produce a credit note's PDF", error);
    return Response.json({ message: "Couldn't produce the PDF. Try again." }, { status: 500, headers: PRIVATE });
  }
}
