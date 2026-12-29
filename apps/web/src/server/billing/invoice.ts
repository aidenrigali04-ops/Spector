import "server-only";
import type { Discount, DisplayStatus, InvoiceStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import type { InvoiceDetail, InvoiceEvent, InvoiceLine, InvoiceRecipient, InvoiceReview } from "@/lib/billing";
import type { Letterhead } from "@/lib/billing-letterhead";
import type { InvoiceTax } from "@/lib/billing-tax";
import { row, rows } from "@/server/sql";
import { letterheadSql } from "./letterhead";

/*
 * One invoice, read as the signed-in member (M5, slice 1). The database decides who sees it: a paralegal, another
 * firm, or anyone outside the matter's wall gets null, the same as for an invoice that doesn't exist.
 */

interface Head {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  displayStatus: DisplayStatus;
  daysPastDue: number;
  approval: InvoiceDetail["approval"];
  version: number;
  clientId: string;
  clientName: string;
  clientAddress: string | null;
  billTo: { client_name?: string; client_address?: string | null } | null;
  matterId: string;
  matterName: string;
  matterNumber: string | null;
  leadName: string | null;
  terms: string;
  issuedOn: string | null;
  dueOn: string | null;
  memo: string | null;
  footer: string | null;
  discountKind: "percent" | "amount" | null;
  discountValue: number | null;
  subtotalCents: number;
  discountCents: number;
  tax: InvoiceTax | null;
  taxableCents: number;
  taxCents: number;
  totalCents: number;
  amountPaidCents: number;
  creditedCents: number;
  clientCreditCents: number;
  keepsCredit: boolean;
  creditMatterOnly: boolean;
  amountDueCents: number;
  hasPdf: boolean;
  voidReason: string | null;
  createdAt: string;
  createdByName: string | null;
  duplicateOfNumber: string | null;
  revisionOf: { id: string; number: string } | null;
  billingRunId: string | null;
  revisedAs: { id: string; number: string | null } | null;
  canApprove: boolean;
  approvalRequired: boolean;
  requestedByName: string | null;
  requestedAt: string | null;
  requestNote: string | null;
  returnedByName: string | null;
  returnedAt: string | null;
  returnNote: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  firmName: string;
  timeZone: string;
  timeIncrementMinutes: number;
  paymentInstructions: string | null;
  letterhead: Letterhead | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readInvoiceOn(q: Queryable, firmId: string, id: string): Promise<InvoiceDetail | null> {
  if (!UUID.test(id)) return null;
  const h = await row<Head>(
    q,
    `select i.id::text as id, i.number, i.status::text as status, v.display_status as "displayStatus",
            v.days_past_due as "daysPastDue", i.approval::text as approval, i.version,
            i.client_id::text as "clientId", c.name as "clientName", c.address as "clientAddress", i.bill_to as "billTo",
            i.matter_id::text as "matterId", m.name as "matterName", m.number as "matterNumber",
            (select p.display_name from public.profiles p where p.id = m.lead_id) as "leadName",
            i.terms, i.issued_on::text as "issuedOn", i.due_on::text as "dueOn", i.memo, i.footer,
            i.discount_kind as "discountKind", i.discount_value as "discountValue",
            i.subtotal_cents as "subtotalCents", i.discount_cents as "discountCents", i.tax_cents as "taxCents",
            -- Both read this way for the same minutes.
            case when to_jsonb(i) ->> 'tax_rate_id' is not null then jsonb_build_object('rateId', to_jsonb(i) ->> 'tax_rate_id', 'name', to_jsonb(i) ->> 'tax_name', 'ppm', (to_jsonb(i) ->> 'tax_ppm')::integer) end as tax,
            coalesce((to_jsonb(i) ->> 'taxable_cents')::bigint, 0) as "taxableCents",
            i.total_cents as "totalCents", i.amount_paid_cents as "amountPaidCents", i.amount_due_cents as "amountDueCents",
            -- Read this way so the page still opens in the minutes before a deploy's migration is on.
            coalesce((to_jsonb(i) ->> 'credited_cents')::bigint, 0) as "creditedCents",
            coalesce((to_jsonb(i) ->> 'client_credit_cents')::bigint, 0) as "clientCreditCents",
            to_jsonb(i) ->> 'client_credit_cents' is not null as "keepsCredit",
            m.access <> 'open' as "creditMatterOnly",
            i.pdf_path is not null as "hasPdf", i.void_reason as "voidReason", i.created_at as "createdAt",
            (select p.display_name from public.profiles p where p.id = i.created_by) as "createdByName",
            (select e.details ->> 'duplicate_of_number' from public.invoice_events e
              where e.invoice_id = i.id and e.type = 'created' limit 1) as "duplicateOfNumber",
            to_jsonb(i) ->> 'billing_run_id' as "billingRunId",
            (select jsonb_build_object('id', o.id, 'number', o.number) from public.invoices o where o.id = i.revision_of) as "revisionOf",
            (select jsonb_build_object('id', r.id, 'number', r.number) from public.invoices r
              where r.revision_of = i.id order by r.created_at desc, r.id limit 1) as "revisedAs",
            private.can_approve(i.id) as "canApprove", s.approval_required as "approvalRequired",
            (select p.display_name from public.profiles p where p.id = i.approval_requested_by) as "requestedByName",
            i.approval_requested_at as "requestedAt", i.approval_request_note as "requestNote",
            (select p.display_name from public.profiles p where p.id = i.approval_returned_by) as "returnedByName",
            i.approval_returned_at as "returnedAt", i.approval_return_note as "returnNote",
            (select p.display_name from public.profiles p where p.id = i.approved_by) as "approvedByName",
            i.approved_at as "approvedAt",
            w.name as "firmName", w.timezone as "timeZone", -- The increment it was billed by, once the database keeps one on each invoice.
            coalesce((to_jsonb(i) ->> 'time_increment_minutes')::integer, s.time_increment_minutes) as "timeIncrementMinutes",
            s.payment_instructions as "paymentInstructions", ${letterheadSql("i.workspace_id")} as letterhead
     from public.invoices i
     join public.invoice_index v on v.id = i.id
     join public.clients c on c.id = i.client_id
     join public.matters m on m.id = i.matter_id
     join public.workspaces w on w.id = i.workspace_id
     join public.billing_settings s on s.workspace_id = i.workspace_id
     where i.id = $1 and i.workspace_id = $2`,
    [id, firmId],
  );
  if (!h) return null;
  const [lines, recipients, events] = await Promise.all([
    rows<InvoiceLine>(
      q,
      `select l.id::text as id, l.kind::text as kind, l.entry_date::text as "entryDate", l.timekeeper_id::text as "timekeeperId",
              l.timekeeper_name as "timekeeperName", l.description, l.minutes, l.quantity, l.rate_cents as "rateCents",
              l.amount_cents as "amountCents", l.time_entry_id::text as "timeEntryId", l.expense_id::text as "expenseId",
              l.list_cents as "listCents", l.write_down_cents as "writeDownCents", l.no_charge as "noCharge", l.adjust_note as "adjustNote",
              l.task_code as "taskCode", l.activity_code as "activityCode",
              coalesce((to_jsonb(l) ->> 'taxed')::boolean, true) as taxed
       from public.invoice_lines l where l.invoice_id = $1 order by l.position`,
      [id],
    ),
    rows<InvoiceRecipient>(q, "select r.kind, r.name, r.email from public.invoice_recipients r where r.invoice_id = $1 order by r.position", [id]),
    rows<InvoiceEvent>(
      q,
      `select e.type, (select p.display_name from public.profiles p where p.id = e.actor_id) as "actorName", e.at, e.details
       from public.invoice_events e where e.invoice_id = $1 order by e.at, e.id`,
      [id],
    ),
  ]);
  const discount: Discount | null =
    h.discountKind === "percent"
      ? { kind: "percent", basisPoints: Number(h.discountValue) }
      : h.discountKind === "amount"
        ? { kind: "amount", cents: Number(h.discountValue) }
        : null;
  const finalized = h.status !== "draft";
  const iso = (at: string | null) => (at ? new Date(at).toISOString() : null);
  const review: InvoiceReview = {
    requestedByName: h.requestedByName,
    requestedAt: iso(h.requestedAt),
    requestNote: h.requestNote,
    returnedByName: h.returnedByName,
    returnedAt: iso(h.returnedAt),
    returnNote: h.returnNote,
    approvedByName: h.approvedByName,
    approvedAt: iso(h.approvedAt),
  };
  return {
    id: h.id,
    number: h.number,
    status: h.status,
    displayStatus: h.displayStatus,
    daysPastDue: h.daysPastDue,
    approval: h.approval,
    version: h.version,
    clientId: h.clientId,
    // A finalized invoice is addressed as it was when it was issued, whatever the client is called now.
    clientName: (finalized && h.billTo?.client_name) || h.clientName,
    clientAddress: finalized && h.billTo ? (h.billTo.client_address ?? null) : h.clientAddress,
    matterId: h.matterId,
    matterName: h.matterName,
    matterNumber: h.matterNumber,
    leadName: h.leadName,
    terms: h.terms,
    issuedOn: h.issuedOn,
    dueOn: h.dueOn,
    memo: h.memo,
    footer: h.footer,
    discount,
    subtotalCents: Number(h.subtotalCents),
    discountCents: Number(h.discountCents),
    tax: h.tax,
    taxableCents: Number(h.taxableCents),
    taxCents: Number(h.taxCents),
    totalCents: Number(h.totalCents),
    amountPaidCents: Number(h.amountPaidCents),
    creditedCents: Number(h.creditedCents),
    clientCreditCents: Number(h.clientCreditCents),
    keepsCredit: h.keepsCredit,
    creditMatterOnly: h.creditMatterOnly,
    amountDueCents: Number(h.amountDueCents),
    hasPdf: h.hasPdf,
    voidReason: h.voidReason,
    createdAt: new Date(h.createdAt).toISOString(),
    createdByName: h.createdByName,
    duplicateOfNumber: h.duplicateOfNumber,
    revisionOf: h.revisionOf,
    billingRunId: h.billingRunId,
    revisedAs: h.revisedAs,
    lines: lines.map((l) => ({
      ...l,
      rateCents: Number(l.rateCents),
      amountCents: Number(l.amountCents),
      listCents: l.listCents === null || l.listCents === undefined ? null : Number(l.listCents),
      writeDownCents: Number(l.writeDownCents ?? 0),
    })),
    recipients,
    events: events.map((e) => ({ ...e, at: new Date(e.at).toISOString() })),
    canFinalize: !h.approvalRequired || h.canApprove || h.approval === "approved",
    canApprove: h.canApprove,
    canCredit: !h.approvalRequired || h.canApprove,
    review,
    firm: { name: h.firmName, timeZone: h.timeZone, timeIncrementMinutes: h.timeIncrementMinutes, paymentInstructions: h.paymentInstructions, letterhead: h.letterhead },
  };
}

export interface Timekeeper {
  id: string;
  name: string;
}

/** The firm's people, for a time line's timekeeper. */
export async function timekeepersOn(q: Queryable, firmId: string): Promise<Timekeeper[]> {
  return rows<Timekeeper>(
    q,
    `select wm.user_id::text as id, coalesce(nullif(p.display_name, ''), p.email) as name
     from public.workspace_members wm join public.profiles p on p.id = wm.user_id
     where wm.workspace_id = $1 and wm.role in ('owner', 'admin', 'attorney', 'paralegal', 'member')
     order by 2`,
    [firmId],
  );
}
