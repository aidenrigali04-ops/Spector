import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import type { Queryable } from "@spector/db";
import { InvoiceDocument } from "@/components/billing/invoice-document";
import { docDataOf, type InvoiceDetail } from "@/lib/billing";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { supabaseAdmin } from "@/lib/supabase-auth";
import { row } from "@/server/sql";

/*
 * A finalized invoice's PDF (M5, slice 1). It is drawn once, by the same component the editor previews with,
 * stored at `<firm id>/<invoice id>.pdf`, and never rebuilt: the stored file is the record of what was issued.
 * Hosted, the files live in the private Storage bucket `invoices`; on this computer, under
 * `<SPECTOR_DATA_DIR>/invoices`. The server reads and writes them only after the database has shown the invoice to
 * the person asking.
 */

type Env = Record<string, string | undefined>;
const BUCKET = "invoices";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PATH = new RegExp(`^${UUID}/${UUID}\\.pdf$`);

interface PdfStore {
  /** The stored bytes, or null when nothing is stored there. */
  read(path: string): Promise<Buffer | null>;
  /** Writes once: an existing file is left as it is. */
  write(path: string, bytes: Buffer): Promise<void>;
}

function store(env: Env = process.env): PdfStore | null {
  if (localDbOn(env)) {
    const file = (path: string) => join(localDataDir(env), BUCKET, path);
    return {
      async read(path) {
        try {
          return await readFile(file(path));
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
          throw err;
        }
      },
      async write(path, bytes) {
        await mkdir(dirname(file(path)), { recursive: true });
        await writeFile(file(path), bytes, { flag: "wx" }).catch((err: NodeJS.ErrnoException) => {
          if (err.code !== "EEXIST") throw err;
        });
      },
    };
  }
  const admin = supabaseAdmin(env);
  if (!admin) return null;
  return {
    async read(path) {
      const { data, error } = await admin.storage.from(BUCKET).download(path);
      if (error) {
        // Only "not there" means nothing is stored. Any other failure must not lead to a second drawing of an
        // invoice whose file is kept.
        const e = error as { status?: number; statusCode?: string | number; message?: string };
        if (e.status === 404 || String(e.statusCode) === "404" || /not.?found/i.test(e.message ?? "")) return null;
        throw new Error("Couldn't read an invoice's stored PDF.", { cause: error });
      }
      return data ? Buffer.from(await data.arrayBuffer()) : null;
    },
    async write(path, bytes) {
      const { error } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: false });
      // "Already exists" is the file from an earlier try: it stays.
      if (error && !/exist|duplicate/i.test(error.message)) throw new Error("Couldn't store an invoice's PDF.", { cause: error });
    },
  };
}

export const invoicePdfPath = (firmId: string, invoiceId: string) => `${firmId}/${invoiceId}.pdf`;

/**
 * A stored PDF by its path, or null: for the pay page, which found the invoice by its link (`pay_page_pdf`) and
 * offers Download invoice only once the issued file is stored.
 */
export async function readStoredInvoicePdf(path: string, env: Env = process.env): Promise<Buffer | null> {
  if (!PATH.test(path)) return null;
  const files = store(env);
  return files ? files.read(path) : null;
}

/** The PDF of an invoice as it stands, drawn now. A draft says DRAFT across the page. */
export function renderInvoicePdf(invoice: InvoiceDetail): Promise<Buffer> {
  return renderToBuffer(InvoiceDocument({ data: docDataOf(invoice) }));
}

/**
 * The stored PDF of a finalized invoice, storing it first if it isn't stored yet. `q` runs as the member who asked
 * and has already read `invoice`. With no store set up the PDF is drawn and returned, and nothing is recorded.
 */
export async function storedInvoicePdf(q: Queryable, firmId: string, invoice: InvoiceDetail, env: Env = process.env): Promise<Buffer> {
  if (invoice.status === "draft") throw new Error("A draft has no stored PDF.");
  const path = invoicePdfPath(firmId, invoice.id);
  if (!PATH.test(path)) throw new Error("Not an invoice path.");
  const files = store(env);
  if (!files) return renderInvoicePdf(invoice);
  const kept = await files.read(path);
  if (kept) {
    if (!invoice.hasPdf) await row(q, "select 1 as one from public.invoice_set_pdf($1, $2)", [invoice.id, path]);
    return kept;
  }
  const bytes = await renderInvoicePdf(invoice);
  await files.write(path, bytes);
  await row(q, "select 1 as one from public.invoice_set_pdf($1, $2)", [invoice.id, path]);
  // Two requests can draw at once; both then return the one file that was kept.
  return (await files.read(path)) ?? bytes;
}
