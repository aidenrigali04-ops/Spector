"use server";

import { csvField, isLedesCode, parseInvoiceQuery, parseTaxId, toXlsx, type XlsxCell } from "@spector/core";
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
/** Amounts as plain numbers, a minus included: only what people typed is guarded against being read as a formula. */
const forCsv = (cell: BillingCell) => (isMoney(cell) ? (cell.cents / 100).toFixed(2) : csvField(csvText(cell)));
const csvOf = (rows: readonly (readonly BillingCell[])[]) => rows.map((r) => `${r.map(forCsv).join(",")}\r\n`).join("");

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
    content: ask.format === "csv" ? `\uFEFF${csvOf([sheet.header, ...sheet.rows])}` : toXlsx(sheet.title, [sheet.header, ...sheet.rows.map((r) => r.map(forExcel))]),
  };
}

/** What a LEDES file needs and is kept from one to the next. */
export type LedesKept = { taxId: string | null; clientCode: string | null; matterCode: string | null };
const Kept = z.string().max(200).nullable();
const Ledes = z.object({
  invoiceId: z.uuid(),
  /** Null from someone who isn't shown it: the file has the firm's. */
  taxId: z.string().max(40).nullable(),
  clientCode: z.string().trim().max(200),
  matterCode: z.string().trim().max(200),
  /** What was kept when the reader opened the page. */
  was: z.object({ taxId: Kept, clientCode: Kept, matterCode: Kept }),
});
export type LedesAsk = z.infer<typeof Ledes>;
export type LedesResult = { ok: true; name: string; content: string; now: LedesKept } | { ok: false; message: string; field?: keyof LedesKept; now?: LedesKept };
const CODE_RULE = "Use up to 20 plain letters, digits and marks, without |, [ or ].";

/**
 * One issued invoice as a LEDES file. Keeps the tax ID (from an owner or admin) and the matter's codes for next time. If
 * someone changed those since the reader's page loaded, nothing is written and the reader is shown what they are now.
 */
export async function exportLedes(input: LedesAsk): Promise<LedesResult> {
  const read = Ledes.safeParse(input);
  if (!read.success) return { ok: false, message: FAILED };
  const { invoiceId, clientCode, matterCode, was } = read.data;
  const typedTaxId = read.data.taxId === null ? null : parseTaxId(read.data.taxId);
  if (read.data.taxId !== null && !typedTaxId) return { ok: false, field: "taxId", message: "Enter the nine digits of the firm's tax ID, like 12-3456789." };
  if (!clientCode) return { ok: false, field: "clientCode", message: "Enter the code this client's billing system expects." };
  if (!isLedesCode(clientCode)) return { ok: false, field: "clientCode", message: CODE_RULE };
  if (matterCode && !isLedesCode(matterCode)) return { ok: false, field: "matterCode", message: CODE_RULE };
  const { data, error } = await tryAsViewer(async (q, v) => {
    const setup = await ledesSetupOn(q, invoiceId);
    if (!setup) return { said: "This invoice can't be exported any more. Reload the page." };
    if (!setup.matterNumber) return { said: "Give the matter a number first: LEDES needs one." };
    if (!isLedesCode(setup.matterNumber)) return { said: "The matter's number is too long for LEDES, or has marks it can't hold. It takes up to 20 plain characters." };
    const now: LedesKept = { taxId: setup.taxId, clientCode: setup.clientCode, matterCode: setup.matterCode };
    if ((typedTaxId && now.taxId !== was.taxId) || now.clientCode !== was.clientCode || now.matterCode !== was.matterCode) {
      return { said: "Someone changed these since you opened the page. This is what they are now: check them and export again.", now };
    }
    const taxId = typedTaxId ?? now.taxId;
    if (!taxId) return { said: "The firm's tax ID isn't set. An owner or an admin can enter it by exporting this invoice once." };
    if (now.taxId !== taxId) await q.query("select public.billing_set_tax_id($1, $2)", [v.firm.id, taxId]);
    await q.query("select public.invoice_ledes_export($1, $2, $3)", [invoiceId, clientCode, matterCode]);
    return { file: await ledesFileOn(q, invoiceId), now: { taxId, clientCode, matterCode: matterCode || null } };
  });
  if (error) {
    if (error.code === "SP403") return { ok: false, field: "taxId", message: "Only an owner or an admin can set the firm's tax ID." };
    if (viewOnlyWords(error)) return { ok: false, field: "clientCode", message: "You can view this matter, not change its codes. Ask someone who works on it to set them." };
    if (error.code === "23503") return { ok: false, message: "This invoice was deleted, or you no longer have access to it." };
    console.error("[spector] Could not export an invoice as LEDES", error.code, error.message);
    return { ok: false, message: FAILED };
  }
  if (data?.said) return { ok: false, message: data.said, now: data.now };
  if (!data?.file) return { ok: false, message: FAILED };
  return { ok: true, name: `${data.file.number}.txt`, content: data.file.text, now: data.now };
}
