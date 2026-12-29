import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { renderToBuffer } from "@react-pdf/renderer";
import type { Queryable } from "@spector/db";
import { CreditNoteDocument } from "@/components/billing/credit-note-document";
import { InvoiceDocument } from "@/components/billing/invoice-document";
import { docDataOf, type CreditNote, type InvoiceDetail } from "@/lib/billing";
import { localDataDir, localDbOn } from "@/lib/local-db";
import { supabaseAdmin } from "@/lib/supabase-auth";
import { row } from "@/server/sql";
import { drawnLogoBytes } from "./letterhead";

/*
 * A finalized invoice's PDF (M5, slice 1). It is drawn once, by the same component the editor previews with,
 * stored at `<firm id>/<invoice id>.pdf`, and never rebuilt: the stored file is the record of what was issued.
 * Hosted, the files live in the private Storage bucket `invoices`; on this computer, under
 * `<SPECTOR_DATA_DIR>/invoices`. The server reads and writes them only after the database has shown the invoice to
 * the person asking. A credit note's PDF (slice 4a) is kept the same way, under its own id.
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

/** Draws a document with the firm's logo on it. A logo that can't be drawn never stops a bill: that one has the firm's name. */
async function withLogo(q: Queryable, invoice: InvoiceDetail, draw: (logoSrc: string | null) => Promise<Buffer>): Promise<Buffer> {
  const bytes = await drawnLogoBytes(q, invoice.firm.letterhead);
  if (!bytes) return draw(null);
  try {
    return await draw(`data:image/png;base64,${bytes.toString("base64")}`);
  } catch (error) {
    console.error("[spector] A firm's logo could not be drawn on a billing PDF", error);
    return draw(null);
  }
}

/** The PDF of an invoice as it stands, drawn now. A draft says DRAFT across the page. */
export function renderInvoicePdf(q: Queryable, invoice: InvoiceDetail): Promise<Buffer> {
  return withLogo(q, invoice, (logoSrc) => renderToBuffer(InvoiceDocument({ data: { ...docDataOf(invoice), logoSrc } })));
}

/**
 * A document's stored PDF, drawing and storing it first if it isn't kept yet. `record` tells the database where it is,
 * as the member who asked. With no store set up the PDF is drawn and returned, and nothing is recorded.
 */
async function keptPdf(path: string, recorded: boolean, draw: () => Promise<Buffer>, record: () => Promise<unknown>, env: Env): Promise<Buffer> {
  if (!PATH.test(path)) throw new Error("Not a billing document's path.");
  const files = store(env);
  if (!files) return draw();
  const kept = await files.read(path);
  if (kept) {
    if (!recorded) await record();
    return kept;
  }
  const bytes = await draw();
  await files.write(path, bytes);
  await record();
  // Two requests can draw at once; both then return the one file that was kept.
  return (await files.read(path)) ?? bytes;
}

/** The stored PDF of a finalized invoice. `q` runs as the member who asked and has already read `invoice`. */
export async function storedInvoicePdf(q: Queryable, firmId: string, invoice: InvoiceDetail, env: Env = process.env): Promise<Buffer> {
  if (invoice.status === "draft") throw new Error("A draft has no stored PDF.");
  const path = invoicePdfPath(firmId, invoice.id);
  return keptPdf(path, invoice.hasPdf, () => renderInvoicePdf(q, invoice), () => row(q, "select 1 as one from public.invoice_set_pdf($1, $2)", [invoice.id, path]), env);
}

/** The stored PDF of a credit note, beside its invoice's under its own id. */
export async function storedCreditNotePdf(q: Queryable, firmId: string, invoice: InvoiceDetail, note: CreditNote, env: Env = process.env): Promise<Buffer> {
  const path = invoicePdfPath(firmId, note.id);
  return keptPdf(
    path,
    note.hasPdf,
    () => withLogo(q, invoice, (logoSrc) => renderToBuffer(CreditNoteDocument({ data: { note, invoice, logoSrc } }))),
    () => row(q, "select 1 as one from public.credit_note_set_pdf($1, $2)", [note.id, path]),
    env,
  );
}
