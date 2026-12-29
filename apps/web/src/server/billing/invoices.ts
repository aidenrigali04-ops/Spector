import "server-only";
import { INVOICE_PAGE_SIZE, type DisplayStatus, type InvoiceQuery, type InvoiceSort, type InvoiceTab } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";

/*
 * The invoices list (M5, slice 1). Every read runs as the signed-in member: the database decides who sees money
 * (owners, admins, attorneys and billing) and which matters they can read, so a paralegal, or anyone outside a
 * matter's wall, gets zero rows and zero totals. The list, its count and the tab totals share one filter builder,
 * so a tab's count is always the number of rows that tab shows.
 */

export interface InvoiceRow {
  id: string;
  number: string | null;
  status: DisplayStatus;
  daysPastDue: number;
  clientId: string;
  clientName: string;
  matterId: string;
  matterLabel: string;
  totalCents: number;
  amountDueCents: number;
  issuedOn: string | null;
  dueOn: string | null;
  createdAt: string;
}

export interface TabTotal {
  tab: InvoiceTab;
  count: number;
  /** What the tab adds up: drafts by their total, outstanding and past due by what is still owed, paid by what was received. */
  cents: number | null;
}

export interface InvoiceList {
  rows: InvoiceRow[];
  total: number;
  page: number;
  pageCount: number;
  tabs: TabTotal[];
  /** Whether the firm has any invoice the reader can see, whatever the filters. */
  any: boolean;
  /** QuickBooks' money bar, whatever the filters: overdue, not due yet, and received in the last 30 days. */
  bar: MoneyBar;
}

export interface MoneyBar {
  overdue: { count: number; cents: number };
  notDue: { count: number; cents: number };
  /** Money received, by the day it was, less what has gone back of it; and how many invoices it was on. */
  received30: { count: number; cents: number };
}

export interface Choice {
  id: string;
  label: string;
}

/** Whether the signed-in person sees billing at all. */
export async function seesBillingOn(q: Queryable, firmId: string): Promise<boolean> {
  return (await row<{ ok: boolean }>(q, "select private.can_see_billing($1) as ok", [firmId]))?.ok === true;
}

/** The same, for a page that reads nothing else of billing. Asked once a request. */
export const viewerSeesBilling = cache((): Promise<boolean> => asViewer((q, viewer) => seesBillingOn(q, viewer.firm.id)));

const TAB_SQL: Record<InvoiceTab, string> = {
  all: "true",
  draft: "v.status = 'draft'",
  outstanding: "v.status = 'open'",
  past_due: "v.display_status = 'past_due'",
  paid: "v.status = 'paid'",
};

const SORT_SQL: Record<InvoiceSort, string> = {
  created_desc: "v.created_at desc, v.id",
  created_asc: "v.created_at asc, v.id",
  due_asc: "v.due_on asc nulls last, v.created_at desc, v.id",
  due_desc: "v.due_on desc nulls last, v.created_at desc, v.id",
  amount_desc: "v.total_cents desc, v.created_at desc, v.id",
  amount_asc: "v.total_cents asc, v.created_at desc, v.id",
  number_desc: "v.number_year desc nulls last, v.number_sequence desc nulls last, v.created_at desc, v.id",
  number_asc: "v.number_year asc nulls last, v.number_sequence asc nulls last, v.created_at desc, v.id",
};

/** The filters in force, without the tab: what the tab totals are counted under. */
function filters(firmId: string, timeZone: string, query: InvoiceQuery): { where: string; params: unknown[] } {
  const params: unknown[] = [firmId];
  const conds = ["v.workspace_id = $1"];
  const add = (sql: (n: string) => string, value: unknown) => {
    params.push(value);
    conds.push(sql(`$${params.length}`));
  };
  if (query.search) {
    const like = `%${query.search.replace(/[\\%_]/g, "\\$&")}%`;
    add((n) => `(v.number ilike ${n} or v.client_name ilike ${n} or v.matter_name ilike ${n} or coalesce(v.matter_number, '') ilike ${n})`, like);
  }
  if (query.clientId) add((n) => `v.client_id = ${n}`, query.clientId);
  if (query.matterId) add((n) => `v.matter_id = ${n}`, query.matterId);
  if (query.createdFrom || query.createdTo) {
    params.push(timeZone);
    const tz = `$${params.length}`;
    if (query.createdFrom) add((n) => `(v.created_at at time zone ${tz})::date >= ${n}::date`, query.createdFrom);
    if (query.createdTo) add((n) => `(v.created_at at time zone ${tz})::date <= ${n}::date`, query.createdTo);
  }
  if (query.dueFrom) add((n) => `v.due_on >= ${n}::date`, query.dueFrom);
  if (query.dueTo) add((n) => `v.due_on <= ${n}::date`, query.dueTo);
  if (query.amountMinCents !== null) add((n) => `v.total_cents >= ${n}`, query.amountMinCents);
  if (query.amountMaxCents !== null) add((n) => `v.total_cents <= ${n}`, query.amountMaxCents);
  return { where: conds.join(" and "), params };
}

const ROW = `v.id::text as id, v.number, v.display_status as status, v.days_past_due as "daysPastDue",
  v.client_id::text as "clientId", v.client_name as "clientName", v.matter_id::text as "matterId",
  case when v.matter_number is null then v.matter_name else v.matter_number || ' · ' || v.matter_name end as "matterLabel",
  v.total_cents as "totalCents", v.amount_due_cents as "amountDueCents", v.issued_on::text as "issuedOn",
  v.due_on::text as "dueOn", v.created_at as "createdAt"`;

export async function readInvoicesOn(q: Queryable, firmId: string, timeZone: string, query: InvoiceQuery): Promise<InvoiceList> {
  const f = filters(firmId, timeZone, query);
  const totals = (await row<Record<string, number>>(
    q,
    `select
       count(*)::int as all_n,
       count(*) filter (where ${TAB_SQL.draft})::int as draft_n,
       coalesce(sum(v.total_cents) filter (where ${TAB_SQL.draft}), 0)::bigint as draft_c,
       count(*) filter (where ${TAB_SQL.outstanding})::int as outstanding_n,
       coalesce(sum(v.amount_due_cents) filter (where ${TAB_SQL.outstanding}), 0)::bigint as outstanding_c,
       count(*) filter (where ${TAB_SQL.past_due})::int as past_due_n,
       coalesce(sum(v.amount_due_cents) filter (where ${TAB_SQL.past_due}), 0)::bigint as past_due_c,
       count(*) filter (where ${TAB_SQL.paid})::int as paid_n,
       -- What the client's credit paid was received on an earlier invoice, and left that one's amount paid.
       coalesce(sum(v.amount_paid_cents + coalesce((to_jsonb(v) ->> 'client_credit_cents')::bigint, 0)) filter (where ${TAB_SQL.paid}), 0)::bigint as paid_c
     from public.invoice_index v where ${f.where}`,
    f.params,
  ))!;
  const tabs: TabTotal[] = [
    { tab: "all", count: Number(totals.all_n), cents: null },
    { tab: "draft", count: Number(totals.draft_n), cents: Number(totals.draft_c) },
    { tab: "outstanding", count: Number(totals.outstanding_n), cents: Number(totals.outstanding_c) },
    { tab: "past_due", count: Number(totals.past_due_n), cents: Number(totals.past_due_c) },
    { tab: "paid", count: Number(totals.paid_n), cents: Number(totals.paid_c) },
  ];
  const total = tabs.find((t) => t.tab === query.tab)!.count;
  const pageCount = Math.max(1, Math.ceil(total / INVOICE_PAGE_SIZE));
  const page = Math.min(query.page, pageCount);
  const list = await rows<InvoiceRow>(
    q,
    `select ${ROW} from public.invoice_index v
     where ${f.where} and ${TAB_SQL[query.tab]}
     order by ${SORT_SQL[query.sort]}
     limit ${INVOICE_PAGE_SIZE} offset ${(page - 1) * INVOICE_PAGE_SIZE}`,
    f.params,
  );
  const any = total > 0 || (await row(q, "select 1 as one from public.invoices where workspace_id = $1 limit 1", [firmId])) !== null;
  const b = (await row<Record<string, string | number>>(
    q,
    `select count(*) filter (where i.status = 'open' and i.due_on < t.today) as overdue_n,
            coalesce(sum(i.amount_due_cents) filter (where i.status = 'open' and i.due_on < t.today), 0) as overdue_c,
            count(*) filter (where i.status = 'open' and i.due_on >= t.today) as not_due_n,
            coalesce(sum(i.amount_due_cents) filter (where i.status = 'open' and i.due_on >= t.today), 0) as not_due_c,
            count(*) filter (where r.cents > 0) as received_n,
            coalesce(sum(r.cents), 0) as received_c
     from public.invoices i
     cross join (select private.billing_today($1) as today) t
     left join lateral (select sum(p.amount_cents - coalesce((to_jsonb(p) ->> 'refunded_cents')::bigint, 0) - coalesce((to_jsonb(p) ->> 'disputed_cents')::bigint, 0)) as cents from public.payments p
                        where p.invoice_id = i.id and p.status = 'succeeded' and p.received_on > t.today - 30) r on true
     where i.workspace_id = $1`,
    [firmId],
  ))!;
  const bar: MoneyBar = {
    overdue: { count: Number(b.overdue_n), cents: Number(b.overdue_c) },
    notDue: { count: Number(b.not_due_n), cents: Number(b.not_due_c) },
    received30: { count: Number(b.received_n), cents: Number(b.received_c) },
  };
  return {
    rows: list.map((r) => ({ ...r, totalCents: Number(r.totalCents), amountDueCents: Number(r.amountDueCents), createdAt: new Date(r.createdAt).toISOString() })),
    total,
    page,
    pageCount,
    bar,
    tabs,
    any,
  };
}

/** What an export holds about each invoice: the list's own rows, under its filters and in its order, up to `limit`. */
export interface InvoiceExportRow {
  number: string | null;
  status: DisplayStatus;
  clientName: string;
  matterNumber: string | null;
  matterName: string;
  issuedOn: string | null;
  dueOn: string | null;
  totalCents: number;
  paidCents: number;
  creditedCents: number;
  clientCreditCents: number;
  /** What the tax is on, the tax, its name, and how much of it credit notes gave back. */
  taxableCents: number;
  taxCents: number;
  taxName: string | null;
  taxCreditedCents: number;
  dueCents: number;
  createdOn: string;
}
export function invoicesForExportOn(q: Queryable, firmId: string, timeZone: string, query: InvoiceQuery, limit: number): Promise<InvoiceExportRow[]> {
  const f = filters(firmId, timeZone, query);
  return rows<InvoiceExportRow>(
    q,
    `select v.number, v.display_status as status, v.client_name as "clientName", v.matter_number as "matterNumber", v.matter_name as "matterName",
            v.issued_on::text as "issuedOn", v.due_on::text as "dueOn", v.total_cents::float8 as "totalCents", v.amount_paid_cents::float8 as "paidCents",
            coalesce((to_jsonb(v) ->> 'credited_cents')::float8, 0) as "creditedCents", coalesce((to_jsonb(v) ->> 'client_credit_cents')::float8, 0) as "clientCreditCents",
            coalesce((t.of ->> 'taxable_cents')::float8, 0) as "taxableCents", coalesce((t.of ->> 'tax_cents')::float8, 0) as "taxCents", t.of ->> 'tax_name' as "taxName",
            coalesce(t.credited, 0) as "taxCreditedCents",
            v.amount_due_cents::float8 as "dueCents", (v.created_at at time zone $${f.params.length + 1})::date::text as "createdOn"
     from public.invoice_index v
     cross join lateral (
       select to_jsonb(i) as of, (select sum((to_jsonb(n) ->> 'tax_cents')::float8) from public.credit_notes n where n.invoice_id = i.id and n.status = 'issued') as credited
       from public.invoices i where i.id = v.id
     ) t
     where ${f.where} and ${TAB_SQL[query.tab]}
     order by ${SORT_SQL[query.sort]} limit $${f.params.length + 2}`,
    [...f.params, timeZone, limit],
  );
}

/** The clients and matters that have an invoice the reader can see: the filter's choices. */
export async function invoiceFilterChoicesOn(q: Queryable, firmId: string): Promise<{ clients: Choice[]; matters: (Choice & { clientId: string })[] }> {
  const [clients, matters] = await Promise.all([
    rows<Choice>(q, "select distinct v.client_id::text as id, v.client_name as label from public.invoice_index v where v.workspace_id = $1 order by 2", [firmId]),
    rows<Choice & { clientId: string }>(
      q,
      `select distinct v.matter_id::text as id, v.matter_name as label, v.client_id::text as "clientId"
       from public.invoice_index v where v.workspace_id = $1 order by 2`,
      [firmId],
    ),
  ]);
  return { clients, matters };
}

/** The matters an invoice can be started on: the ones the reader can work on that aren't closed, with their client. */
export async function billableMattersOn(q: Queryable, firmId: string): Promise<Choice[]> {
  return rows<Choice>(
    q,
    `select m.id::text as id, c.name || ' · ' || m.name as label
     from public.matters m join public.clients c on c.id = m.client_id
     where m.workspace_id = $1 and m.status <> 'closed' and c.deleted_at is null and not private.views_matter_only(m.id)
     order by c.name, m.name`,
    [firmId],
  );
}

/** A draft whose approval was asked of the reader: the matter's lead attorney, an admin or the owner. */
export interface AwaitingApproval {
  id: string;
  label: string;
  totalCents: number;
  requestedByName: string | null;
}

/** The drafts waiting on the reader's approval, oldest request first (Slice 2b). */
export async function awaitingApprovalOn(q: Queryable, firmId: string): Promise<AwaitingApproval[]> {
  const found = await rows<AwaitingApproval>(
    q,
    `select i.id::text as id, c.name || ' · ' || m.name as label, i.total_cents as "totalCents",
            (select p.display_name from public.profiles p where p.id = i.approval_requested_by) as "requestedByName"
     from public.invoices i join public.clients c on c.id = i.client_id join public.matters m on m.id = i.matter_id
     where i.workspace_id = $1 and i.status = 'draft' and i.approval = 'waiting' and i.approval_requested_at is not null
       and private.can_approve(i.id)
     order by i.approval_requested_at limit 20`,
    [firmId],
  );
  return found.map((a) => ({ ...a, totalCents: Number(a.totalCents) }));
}
