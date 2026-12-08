import { toCsv, toXlsx } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { csvText, EXPORT_LIMIT, exportFileName, exportRecords } from "@/server/crm/export";
import { PRIVATE, refuseVisitor } from "@/server/crm/route-guard";
import { asViewer } from "@/server/sql";

const MANY = { client: "clients", person: "people", matter: "matters" } as const;
const TYPE = { csv: "text/csv; charset=utf-8", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as const;

const Body = z.object({
  object: z.enum(["client", "person", "matter"]),
  /** The index's address as the table reads it. */
  params: z.string().max(8_000),
  /** A page's selection: at most a page of rows. */
  ids: z.array(z.uuid()).min(1).max(100).optional(),
  format: z.enum(["csv", "xlsx"]),
});

/** A file name in a header: plain ASCII for older browsers, and the real one in UTF-8 (RFC 6266). */
function disposition(name: string): string {
  const ascii = name
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Export view, and Export in the bulk bar: the index's records (or the selected ones) as CSV or
 * Excel, with the table's columns. The audit log has it before the file is handed over.
 */
export async function POST(request: Request) {
  const refused = await refuseVisitor();
  if (refused) return refused;
  // A form on another site can't send JSON without asking first: only the app's own fetch gets here.
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ message: "That export can't be made." }, { status: 415, headers: PRIVATE });
  }
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ message: "That export can't be made." }, { status: 400, headers: PRIVATE });
  const { object, params, ids, format } = body.data;

  try {
    const exported = await exportRecords(object, params, ids ?? null);
    if (!exported.ok) {
      const message =
        exported.reason === "view_missing"
          ? "That view was deleted. Open another view and export again."
          : exported.reason === "segment_missing"
            ? "A segment in these filters was deleted, so there's nothing to export. Remove it and try again."
            : `Exports hold up to ${EXPORT_LIMIT.toLocaleString("en-US")} ${MANY[object]}. Narrow the filters and try again.`;
      return Response.json({ message }, { status: 409, headers: PRIVATE });
    }
    const { sheet } = exported;
    const viewer = await asViewer(async (q, viewer) => {
      // The member records their own export; the database writes its audit line, naming the view only
      // if the firm may see it (a firm view, or a built-in one).
      await q.query("select public.record_export($1, $2, $3, $4, $5, $6)", [
        viewer.firm.id,
        object,
        format,
        sheet.rows.length,
        sheet.viewId,
        sheet.viewId ? null : sheet.view,
      ]);
      return viewer;
    });

    const rows = [sheet.header, ...sheet.rows];
    // A byte-order mark, so Excel reads the CSV as UTF-8.
    const file = format === "csv" ? `\uFEFF${toCsv(rows.map((row) => row.map(csvText)))}` : toXlsx(sheet.title, rows);
    return new Response(file, {
      headers: {
        ...PRIVATE,
        "Content-Type": TYPE[format],
        "Content-Disposition": disposition(exportFileName(sheet, format, new Date(), viewer.firm.timezone)),
        "X-Export-Count": String(sheet.rows.length),
      },
    });
  } catch (error) {
    unstable_rethrow(error);
    console.error("[spector] Could not export", error);
    return Response.json({ message: "Couldn't export. Try again." }, { status: 500, headers: PRIVATE });
  }
}
