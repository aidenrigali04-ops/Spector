import { toXlsx } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { reviewCsv, reviewExportFileName, reviewExportRows } from "@/lib/review-export";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { getReviewTableOn } from "@/server/review-tables/queries";
import { asViewer } from "@/server/sql";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TYPE = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as const;
const MISSING = { message: "This table wasn't found." };

/** A file name in a header: plain ASCII for older browsers, and the real one in UTF-8 (RFC 6266). */
function disposition(name: string): string {
  const ascii = name
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * A review table as CSV or Excel, with each answer's review state and source. It is read as the member who asked:
 * a table on a matter they can't read is not found, exactly as a missing one, and nothing of it is written.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/review-tables/[id]/export">) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  const { id } = await params;
  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (!UUID.test(id) || (format !== "csv" && format !== "xlsx")) return Response.json(MISSING, { status: 404, headers: PRIVATE });
  try {
    const { table, timeZone } = await asViewer(async (q, v) => ({ table: await getReviewTableOn(q, v.firm.id, id), timeZone: v.firm.timezone }));
    if (!table) return Response.json(MISSING, { status: 404, headers: PRIVATE });
    const rows = reviewExportRows(table, url.origin, timeZone);
    // A byte-order mark, so Excel reads the CSV as UTF-8.
    const file = format === "csv" ? `\uFEFF${reviewCsv(rows)}` : toXlsx(table.name, rows);
    return new Response(file, {
      headers: {
        ...PRIVATE,
        "Content-Type": TYPE[format],
        "Content-Disposition": disposition(reviewExportFileName(table.name, format, new Date(), timeZone)),
        "X-Export-Count": String(table.documents.length),
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not export a review table", error);
    return Response.json({ message: "Couldn't export. Try again." }, { status: 500, headers: PRIVATE });
  }
}
