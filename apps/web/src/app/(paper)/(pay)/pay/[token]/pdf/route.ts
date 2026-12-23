import { unstable_rethrow } from "next/navigation";
import { payPagePdfPath } from "@/server/billing/payments";
import { readStoredInvoicePdf } from "@/server/billing/pdf";

const PRIVATE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };

/** Download invoice, from the pay page: the stored PDF of the invoice behind the link, the file that was issued. */
export async function GET(_request: Request, { params }: RouteContext<"/pay/[token]/pdf">) {
  const { token } = await params;
  try {
    const path = await payPagePdfPath(token);
    const bytes = path ? await readStoredInvoicePdf(path) : null;
    if (!bytes) return Response.json({ message: "This invoice's PDF isn't available." }, { status: 404, headers: PRIVATE });
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...PRIVATE,
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.length),
        "Content-Disposition": 'attachment; filename="invoice.pdf"',
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not read a pay page's PDF", error);
    return Response.json({ message: "Couldn't get the PDF. Try again." }, { status: 500, headers: PRIVATE });
  }
}
