import "server-only";
import {
  BILLABLE_LABELS,
  DESTINATION_LABELS,
  DISPLAY_STATUS_LABELS,
  INVOICE_TAB_LABELS,
  PAYMENT_STATUS_LABELS,
  paymentMethodLabel,
  toLedes1998b,
  type BillableKind,
  type InvoiceQuery,
  type LedesInvoice,
  type LedesLine,
  type PaymentDestination,
  type PaymentMethod,
  type PaymentStatus,
  type XlsxDate,
} from "@spector/core";
import type { Queryable } from "@spector/db";
import { expenseTypeName } from "@/lib/billing-lists";
import { row, rows } from "../sql";
import { invoicesForExportOn } from "./invoices";
import { readExpenseTypesOn } from "./lists";
import { hasRetainers } from "./payments";

/*
 * Billing's exports (M5, Slice 5b), read as the signed-in member: a file holds only what they can see on the page.
 * A list goes out as CSV or Excel, and one issued invoice as a LEDES 1998B file.
 */

/** The most rows one export holds; record_exports holds to the same. */
export const BILLING_EXPORT_LIMIT = 10_000;

/** An amount: a number a spreadsheet adds up, and "1234.50" in a CSV. */
export interface MoneyCell {
  cents: number;
}
export type BillingCell = string | number | null | XlsxDate | MoneyCell;
export interface BillingSheet {
  title: string;
  /** What the rows are of, for the file's name: a tab, or the days. */
  of: string;
  header: string[];
  rows: BillingCell[][];
}

/** Whether the database can record billing's exports yet. */
export async function hasBillingExports(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.matter_billing') is not null as "on"`))?.on === true;
}

const money = (cents: number): MoneyCell => ({ cents: Number(cents) });
const day = (iso: string | null): XlsxDate | null => (iso ? { date: iso } : null);
const hours = (minutes: number | null) => (minutes === null ? null : Math.round((minutes / 60) * 100) / 100);
const STATE_LABELS: Record<string, string> = { unbilled: "Unbilled", on_draft: "On a draft", billed: "Billed" };
/** One more than the limit, so a list that is too long is known without counting it. */
const ONE_OVER = BILLING_EXPORT_LIMIT + 1;

export async function invoiceSheetOn(q: Queryable, firmId: string, timeZone: string, query: InvoiceQuery): Promise<BillingSheet> {
  const list = await invoicesForExportOn(q, firmId, timeZone, query, ONE_OVER);
  return {
    title: "Invoices",
    of: INVOICE_TAB_LABELS[query.tab],
    header: ["Number", "Status", "Client", "Matter number", "Matter", "Issued", "Due", "Taxable amount", "Tax", "Tax name", "Total", "Paid", "Credited", "Tax credited", "Client credit used", "Amount due", "Created"],
    rows: list.map((i) => [
      i.number,
      DISPLAY_STATUS_LABELS[i.status],
      i.clientName,
      i.matterNumber,
      i.matterName,
      day(i.issuedOn),
      day(i.dueOn),
      money(i.taxableCents),
      money(i.taxCents),
      i.taxName,
      money(i.totalCents),
      money(i.paidCents),
      money(i.creditedCents),
      money(i.taxCreditedCents),
      money(i.clientCreditCents),
      money(i.dueCents),
      day(i.createdOn),
    ]),
  };
}

export interface Days {
  from: string;
  to: string;
}

interface WorkRow {
  day: string;
  personName: string;
  clientName: string;
  matterNumber: string | null;
  matterName: string;
  minutes: number | null;
  quantity: number | null;
  rateCents: number;
  amountCents: number;
  billable: BillableKind;
  description: string;
  taskCode: string | null;
  activityCode: string | null;
  expenseType: string | null;
  hasReceipt: boolean;
  state: string;
  invoiceNumber: string | null;
}

/** Work between two days, one person's or everyone's the reader can see, in the order it was done. */
async function workOn(q: Queryable, firmId: string, kind: "time" | "expense", days: Days, person: string | null): Promise<WorkRow[]> {
  return rows<WorkRow>(
    q,
    `select w.day::text as day, w.person_name as "personName", c.name as "clientName", m.number as "matterNumber", m.name as "matterName",
            w.minutes, w.quantity, w.rate_cents::float8 as "rateCents", w.amount_cents::float8 as "amountCents", w.billable, w.description,
            e.task_code as "taskCode", e.activity_code as "activityCode", w.expense_type as "expenseType",
            (w.receipt_path is not null) as "hasReceipt", w.state, w.invoice_number as "invoiceNumber"
     from public.work_items w
     join public.matters m on m.id = w.matter_id
     join public.clients c on c.id = w.client_id
     left join public.time_entries e on w.kind = 'time' and e.id = w.id
     where w.workspace_id = $1 and w.kind = $2 and w.day between $3::date and $4::date and ($5::uuid is null or w.person_id = $5::uuid)
     order by w.day, w.created_at, w.id limit $6`,
    [firmId, kind, days.from, days.to, person, ONE_OVER],
  );
}
const between = (days: Days) => (days.from === days.to ? days.from : `${days.from} to ${days.to}`);

export async function timeSheetOn(q: Queryable, firmId: string, days: Days, person: string | null): Promise<BillingSheet> {
  const list = await workOn(q, firmId, "time", days, person);
  return {
    title: "Time",
    of: between(days),
    header: ["Date", "Timekeeper", "Client", "Matter number", "Matter", "Hours", "Rate", "Amount", "Billable", "Task code", "Activity code", "Description", "Billing", "Invoice"],
    rows: list.map((w) => [
      day(w.day),
      w.personName,
      w.clientName,
      w.matterNumber,
      w.matterName,
      hours(w.minutes),
      money(w.rateCents),
      money(w.amountCents),
      BILLABLE_LABELS[w.billable],
      w.taskCode,
      w.activityCode,
      w.description,
      STATE_LABELS[w.state] ?? w.state,
      w.invoiceNumber,
    ]),
  };
}

export async function expenseSheetOn(q: Queryable, firmId: string, days: Days, person: string | null): Promise<BillingSheet> {
  const list = await workOn(q, firmId, "expense", days, person);
  const types = await readExpenseTypesOn(q, firmId);
  return {
    title: "Expenses",
    of: between(days),
    header: ["Date", "Paid by", "Client", "Matter number", "Matter", "Type", "Description", "Quantity", "Each", "Amount", "Billable", "Receipt", "Billing", "Invoice"],
    rows: list.map((w) => [
      day(w.day),
      w.personName,
      w.clientName,
      w.matterNumber,
      w.matterName,
      expenseTypeName(types, w.expenseType),
      w.description,
      w.quantity,
      money(w.rateCents),
      // What it cost, whether or not the client pays it: the Billable column says which.
      money((w.quantity ?? 1) * Number(w.rateCents)),
      BILLABLE_LABELS[w.billable],
      w.hasReceipt ? "Yes" : "No",
      STATE_LABELS[w.state] ?? w.state,
      w.invoiceNumber,
    ]),
  };
}

export async function paymentSheetOn(q: Queryable, firmId: string, days: Days): Promise<BillingSheet> {
  const retainers = await hasRetainers(q);
  const list = await rows<{
    receivedOn: string;
    invoiceNumber: string | null;
    clientName: string;
    matterNumber: string | null;
    matterName: string;
    method: PaymentMethod;
    reference: string | null;
    cardLast4: string | null;
    status: PaymentStatus;
    amountCents: number;
    refundedCents: number;
    disputedCents: number;
    feeCents: number;
    destination: PaymentDestination;
  }>(
    q,
    `select p.received_on::text as "receivedOn", ${retainers ? "case when p.retainer_id is not null then 'Retainer request' else i.number end" : "i.number"} as "invoiceNumber", c.name as "clientName", m.number as "matterNumber", m.name as "matterName",
            p.method, p.reference, p.card_last4 as "cardLast4", p.status, p.amount_cents::float8 as "amountCents",
            coalesce((to_jsonb(p) ->> 'refunded_cents')::float8, 0) as "refundedCents", coalesce((to_jsonb(p) ->> 'disputed_cents')::float8, 0) as "disputedCents",
            p.fee_cents::float8 as "feeCents", p.destination
     from public.payments p
     left join public.invoices i on i.id = p.invoice_id
     ${retainers ? "left join public.retainer_requests rr on rr.id = p.retainer_id" : ""}
     join public.matters m on m.id = ${retainers ? "coalesce(i.matter_id, rr.matter_id)" : "i.matter_id"}
     join public.clients c on c.id = coalesce(i.client_id, m.client_id)
     where p.workspace_id = $1 and p.status <> 'requires_payment_method' and p.received_on between $2::date and $3::date
     order by p.received_on, p.created_at, p.id limit $4`,
    [firmId, days.from, days.to, ONE_OVER],
  );
  return {
    title: "Payments",
    of: between(days),
    header: ["Received", "Invoice", "Client", "Matter number", "Matter", "Method", "Reference", "Status", "Amount", "Refunded", "Held or taken back by the bank", "Card fee", "Account"],
    rows: list.map((p) => [
      day(p.receivedOn),
      p.invoiceNumber,
      p.clientName,
      p.matterNumber,
      p.matterName,
      paymentMethodLabel(p.method),
      p.reference ?? (p.cardLast4 ? `Card ending ${p.cardLast4}` : null),
      PAYMENT_STATUS_LABELS[p.status],
      money(p.amountCents),
      money(p.refundedCents),
      money(p.disputedCents),
      money(p.feeCents),
      DESTINATION_LABELS[p.destination],
    ]),
  };
}

/* ───────────────────────────── LEDES ───────────────────────────── */

/** What the LEDES dialog starts from: what is kept already, and what the lines can't say. */
export interface LedesSetup {
  taxId: string | null;
  clientCode: string | null;
  matterCode: string | null;
  matterNumber: string | null;
  lines: Pick<LedesLine, "kind" | "taskCode" | "timekeeperId" | "timekeeperName">[];
}

/** Null for a draft or a void invoice, one the reader can't open, and before the database keeps the codes. */
export async function ledesSetupOn(q: Queryable, invoiceId: string): Promise<LedesSetup | null> {
  if (!(await hasBillingExports(q))) return null;
  const found = await row<Omit<LedesSetup, "lines">>(
    q,
    `select s.tax_id as "taxId", m.number as "matterNumber",
            -- The firm's code for a client is the same on their other matters.
            coalesce(b.ledes_client_code, (select o.ledes_client_code from public.matter_billing o join public.matters om on om.id = o.matter_id
                                           where om.client_id = i.client_id and o.ledes_client_code is not null order by o.updated_at desc limit 1)) as "clientCode",
            b.ledes_matter_code as "matterCode"
     from public.invoices i
     join public.matters m on m.id = i.matter_id
     join public.billing_settings s on s.workspace_id = i.workspace_id
     left join public.matter_billing b on b.matter_id = i.matter_id
     where i.id = $1 and i.status in ('open', 'paid', 'uncollectible')`,
    [invoiceId],
  );
  if (!found) return null;
  const lines = await rows<LedesSetup["lines"][number]>(
    q,
    `select l.kind::text as kind, l.task_code as "taskCode", l.timekeeper_id::text as "timekeeperId", l.timekeeper_name as "timekeeperName"
     from public.invoice_lines l where l.invoice_id = $1 order by l.position`,
    [invoiceId],
  );
  return { ...found, lines };
}

/** The invoice as a LEDES file, once its codes are kept. Null when it can't be opened, or a code it needs is missing. */
export async function ledesFileOn(q: Queryable, invoiceId: string): Promise<{ number: string; text: string } | null> {
  const found = await row<Omit<LedesInvoice, "lines" | "description"> & { matterName: string }>(
    q,
    `select i.number, i.issued_on::text as "issuedOn", i.total_cents::float8 as "totalCents", i.discount_cents::float8 as "discountCents", i.tax_cents::float8 as "taxCents", to_jsonb(i) ->> 'tax_name' as "taxName",
            coalesce((to_jsonb(i) ->> 'time_increment_minutes')::integer, s.time_increment_minutes) as "incrementMinutes", s.tax_id as "firmTaxId", b.ledes_client_code as "clientCode", b.ledes_matter_code as "clientMatterCode",
            m.number as "matterNumber", m.name as "matterName"
     from public.invoices i
     join public.matters m on m.id = i.matter_id
     join public.billing_settings s on s.workspace_id = i.workspace_id
     join public.matter_billing b on b.matter_id = i.matter_id
     where i.id = $1 and i.status in ('open', 'paid', 'uncollectible')`,
    [invoiceId],
  );
  if (!found?.firmTaxId || !found.clientCode || !found.matterNumber) return null;
  const lines = await rows<LedesLine & { expenseType: string | null; firmId: string }>(
    q,
    `select l.kind::text as kind, l.entry_date::text as date, l.minutes, l.quantity, l.rate_cents::float8 as "rateCents", l.list_cents::float8 as "listCents",
            l.amount_cents::float8 as "amountCents", l.description, l.task_code as "taskCode", l.activity_code as "activityCode", x.expense_type as "expenseType",
            to_jsonb(l) ->> 'expense_code' as "expenseCode", l.workspace_id::text as "firmId", l.timekeeper_id::text as "timekeeperId", l.timekeeper_name as "timekeeperName"
     from public.invoice_lines l left join public.expenses x on x.id = l.expense_id
     where l.invoice_id = $1 order by l.position`,
    [invoiceId],
  );
  // The code it was issued with. An invoice from before those were kept has its types' codes of today.
  const types = lines[0] ? await readExpenseTypesOn(q, lines[0].firmId) : [];
  const coded = lines.map((l) => ({ ...l, expenseCode: l.expenseCode ?? types.find((t) => t.key === l.expenseType)?.ledesCode ?? null }));
  return { number: found.number, text: toLedes1998b({ ...found, description: `Professional services, ${found.matterName}`, lines: coded }) };
}
