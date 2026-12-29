"use server";

import { isLedesCode, parseInvoiceQuery, parseTaxId, toCsv, toXlsx, type XlsxCell } from "@spector/core";
import type { Queryable } from "@spector/db";
import { z } from "zod";
import {
  BILLING_EXPORT_LIMIT,
  expenseSheetOn,
  invoiceSheetOn,
  ledesFileOn,
  ledesSetupOn,
  paymentSheetOn,
  timeSheetOn,
  type BillingCell,
  type BillingSheet,
} from "@/server/billing/exports";
import { seesBillingOn } from "@/server/billing/invoices";
import { csvText, exportFileName } from "@/server/crm/export";
import { viewOnlyWords } from "@/server/crm/view-only";
import { tryAsViewer } from "@/server/sql";
import type { Viewer } from "@/server/viewer";

/*
 * Billing's exports (M5, Slice 5b). Each is read as the person asking and recorded in the audit log in the same
 * transaction, before the file is handed over.
 */

const FAILED = "Couldn't export. Try again.";
const Format = z.enum(["csv", "xlsx"]);
const Days = { from: z.iso.date(), to: z.iso.date(), everyone: z.boolean() };
const Asked = z.discriminatedUnion("list", [
  /** The invoice list's address, as the page reads it. */
  z.object({ list: z.literal("invoices"), format: Format, params: z.string().max(2_000) }),
  z.object({ list: z.literal("time"), format: Format, ...Days }),
  z.object({ list: z.literal("expenses"), format: Format, ...Days }),
  z.object({ list: z.literal("payments"), format: Format, ...Days }),
]);
export type BillingExportAsk = z.infer<typeof Asked>;
export type BillingFile = { ok: true; name: string; count: number; content: string | Uint8Array<ArrayBuffer> } | { ok: false; message: string };

const OBJECT = { invoices: "invoice", time: "time", expenses: "expense", payments: "payment" } as const;

async function sheetOn(q: Queryable, v: Viewer, ask: BillingExportAsk): Promise<BillingSheet> {
  if (ask.list === "invoices") return invoiceSheetOn(q, v.firm.id, v.firm.timezone, parseInvoiceQuery(new URLSearchParams(ask.params)));
  const days = { from: ask.from, to: ask.to };
  if (ask.list === "payments") return paymentSheetOn(q, v.firm.id, days);
  const person = ask.everyone && (await seesBillingOn(q, v.firm.id)) ? null : v.id;
  return ask.list === "time" ? timeSheetOn(q, v.firm.id, days, person) : expenseSheetOn(q, v.firm.id, days, person);
}

const isMoney = (cell: BillingCell): cell is { cents: number } => cell !== null && typeof cell === "object" && "cents" in cell;
const forExcel = (cell: BillingCell): XlsxCell => (isMoney(cell) ? cell.cents / 100 : cell);
const forCsv = (cell: BillingCell) => (isMoney(cell) ? (cell.cents / 100).toFixed(2) : csvText(cell));

/** One of billing's lists as a file. */
export async function exportBilling(input: BillingExportAsk): Promise<BillingFile> {
  const read = Asked.safeParse(input);
  if (!read.success) return { ok: false, message: "Enter both days." };
  const ask = read.data;
  if (ask.list !== "invoices" && ask.from > ask.to) return { ok: false, message: "The first day is after the last." };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const sheet = await sheetOn(q, v, ask);
    if (sheet.rows.length > BILLING_EXPORT_LIMIT) return { sheet: null, timeZone: v.firm.timezone };
    await q.query("select public.record_export($1, $2, $3, $4)", [v.firm.id, OBJECT[ask.list], ask.format, sheet.rows.length]);
    return { sheet, timeZone: v.firm.timezone };
  });
  if (error) {
    if (error.code === "42501") return { ok: false, message: "Your role can't export this." };
    console.error("[spector] Could not export billing", error.code, error.message);
    return { ok: false, message: FAILED };
  }
  if (!data?.sheet) {
    return { ok: false, message: `An export holds up to ${BILLING_EXPORT_LIMIT.toLocaleString("en-US")} rows. ${ask.list === "invoices" ? "Narrow the filters" : "Choose fewer days"} and try again.` };
  }
  const { sheet, timeZone } = data;
  return {
    ok: true,
    name: exportFileName({ title: sheet.title, view: sheet.of }, ask.format, new Date(), timeZone),
    count: sheet.rows.length,
    // A byte-order mark, so Excel reads the CSV as UTF-8.
    content: ask.format === "csv" ? `\uFEFF${toCsv([sheet.header, ...sheet.rows.map((r) => r.map(forCsv))])}` : toXlsx(sheet.title, [sheet.header, ...sheet.rows.map((r) => r.map(forExcel))]),
  };
}

const Ledes = z.object({ invoiceId: z.uuid(), taxId: z.string().max(40), clientCode: z.string().trim().max(200), matterCode: z.string().trim().max(200) });
export type LedesResult = { ok: true; name: string; content: string } | { ok: false; message: string; field?: "taxId" | "clientCode" | "matterCode" };
const CODE_RULE = "Use up to 20 plain letters, digits and marks, without |, [ or ].";

/** One issued invoice as a LEDES file. Keeps the tax ID (from an owner or admin) and the matter's codes for next time. */
export async function exportLedes(input: { invoiceId: string; taxId: string; clientCode: string; matterCode: string }): Promise<LedesResult> {
  const read = Ledes.safeParse(input);
  if (!read.success) return { ok: false, message: FAILED };
  const { invoiceId, clientCode, matterCode } = read.data;
  const taxId = parseTaxId(read.data.taxId);
  if (!taxId) return { ok: false, field: "taxId", message: "Enter the nine digits of the firm's tax ID, like 12-3456789." };
  if (!clientCode) return { ok: false, field: "clientCode", message: "Enter the code this client's billing system expects." };
  if (!isLedesCode(clientCode)) return { ok: false, field: "clientCode", message: CODE_RULE };
  if (matterCode && !isLedesCode(matterCode)) return { ok: false, field: "matterCode", message: CODE_RULE };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const setup = await ledesSetupOn(q, invoiceId);
    if (!setup) return { said: "This invoice can't be exported any more. Reload the page." };
    if (!setup.matterNumber) return { said: "Give the matter a number first: LEDES needs one." };
    if (!isLedesCode(setup.matterNumber)) return { said: "The matter's number is too long for LEDES, or has marks it can't hold. It takes up to 20 plain characters." };
    if (setup.taxId !== taxId) await q.query("select public.billing_set_tax_id($1, $2)", [v.firm.id, taxId]);
    await q.query("select public.invoice_ledes_export($1, $2, $3)", [invoiceId, clientCode, matterCode]);
    return { file: await ledesFileOn(q, invoiceId) };
  });
  if (error) {
    if (error.code === "SP403") return { ok: false, field: "taxId", message: "Only an owner or an admin can set the firm's tax ID." };
    if (viewOnlyWords(error)) return { ok: false, field: "clientCode", message: "You can view this matter, not change its codes. Ask someone who works on it to set them." };
    if (error.code === "23503") return { ok: false, message: "This invoice was deleted, or you no longer have access to it." };
    console.error("[spector] Could not export an invoice as LEDES", error.code, error.message);
    return { ok: false, message: FAILED };
  }
  if (data?.said) return { ok: false, message: data.said };
  if (!data?.file) return { ok: false, message: FAILED };
  return { ok: true, name: `${data.file.number}.txt`, content: data.file.text };
}
