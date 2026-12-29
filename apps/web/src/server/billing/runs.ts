import "server-only";
import { runBillsTime, type DisplayStatus, type FeeTerms, type InvoiceStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import { row, rows } from "../sql";

/*
 * Billing runs (M5, Slice 5a), read as the signed-in member: what could be billed, a run's invoices and past runs.
 * Counts and totals are of what the reader can open; nothing says there is more.
 */

/** Whether the live database has billing runs yet: a deploy's code is on for a few minutes before its migration. */
export async function hasBillingRuns(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.billing_runs') is not null as "on"`))?.on === true;
}

/** A matter with work a run could bill, and what it would bill. */
export interface RunCandidate {
  matterId: string;
  matterLabel: string;
  clientId: string;
  clientName: string;
  leadId: string | null;
  leadName: string | null;
  practiceArea: string | null;
  feeTerms: FeeTerms | null;
  /** False where only expenses are billed: the matter isn't billed by the hour. */
  billsTime: boolean;
  closed: boolean;
  items: number;
  minutes: number;
  timeCents: number;
  expenseCents: number;
  oldest: string;
  /** The newest draft it already has. */
  draftId: string | null;
}

export async function runCandidatesOn(q: Queryable, firmId: string, through: string): Promise<RunCandidate[]> {
  const found = await rows<Omit<RunCandidate, "billsTime">>(
    q,
    `select c.matter_id::text as "matterId", case when c.matter_number is null then c.matter_name else c.matter_number || ' · ' || c.matter_name end as "matterLabel",
            c.client_id::text as "clientId", c.client_name as "clientName", c.lead_id::text as "leadId",
            case when c.lead_id is not null then coalesce(nullif(p.display_name, ''), p.email, 'Former member') end as "leadName",
            nullif(btrim(c.practice_area), '') as "practiceArea", c.fee_terms as "feeTerms", c.closed, c.items, c.minutes, c.time_cents as "timeCents",
            c.expense_cents as "expenseCents", c.oldest::text as oldest, c.draft_id::text as "draftId"
     from public.billing_run_candidates($1, $2::date) c left join public.profiles p on p.id = c.lead_id`,
    [firmId, through],
  );
  return found.map((c) => ({ ...c, billsTime: runBillsTime(c.feeTerms), minutes: Number(c.minutes), timeCents: Number(c.timeCents), expenseCents: Number(c.expenseCents) }));
}

export interface RunInvoice {
  id: string;
  version: number;
  number: string | null;
  clientId: string;
  clientName: string;
  matterId: string;
  matterLabel: string;
  status: InvoiceStatus;
  displayStatus: DisplayStatus;
  daysPastDue: number;
  totalCents: number;
  approval: "not_required" | "waiting" | "approved";
  /** Whether its attorney was asked to approve it. */
  asked: boolean;
  /** The note it was sent back with, until it is asked for again. */
  returnNote: string | null;
  canApprove: boolean;
  /** Whether this person can finalize it as it stands. */
  canFinalize: boolean;
  hasRecipient: boolean;
  /** Emailed to the client. */
  sent: boolean;
  /** An email of it is waiting: the mail server hasn't taken it yet. */
  queued: boolean;
  /** Finalized, and it can still be emailed. */
  canSend: boolean;
  /** Pieces of the matter's work up to the run's day that are on no invoice. */
  left: number;
}

export interface BillingRun {
  id: string;
  throughDate: string;
  createdAt: string;
  createdByName: string | null;
  invoices: RunInvoice[];
}

/** A run with the invoices the reader can open. Null when it isn't theirs to see, or doesn't exist. */
export async function readBillingRunOn(q: Queryable, firmId: string, id: string): Promise<BillingRun | null> {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !(await hasBillingRuns(q))) return null;
  const run = await row<Omit<BillingRun, "invoices">>(
    q,
    `select r.id::text as id, r.through_date::text as "throughDate", r.created_at as "createdAt",
            (select p.display_name from public.profiles p where p.id = r.created_by) as "createdByName"
     from public.billing_runs r where r.id = $1 and r.workspace_id = $2`,
    [id, firmId],
  );
  if (!run) return null;
  const invoices = await rows<RunInvoice>(
    q,
    `select i.id::text as id, i.version, i.number, i.client_id::text as "clientId", v.client_name as "clientName", i.matter_id::text as "matterId",
            case when v.matter_number is null then v.matter_name else v.matter_number || ' · ' || v.matter_name end as "matterLabel",
            i.status::text as status, v.display_status as "displayStatus", v.days_past_due as "daysPastDue", i.total_cents as "totalCents",
            case when s.approval_required then i.approval::text else 'not_required' end as approval, i.approval_requested_at is not null as asked,
            case when i.approval_requested_at is null then i.approval_return_note end as "returnNote",
            private.can_approve(i.id) as "canApprove",
            i.status = 'draft' and (not s.approval_required or i.approval = 'approved' or private.can_approve(i.id)) as "canFinalize",
            exists (select 1 from public.invoice_recipients r where r.invoice_id = i.id and r.kind = 'to') as "hasRecipient",
            exists (select 1 from public.invoice_events e where e.invoice_id = i.id and e.type = 'sent') as sent,
            exists (select 1 from public.email_outbox o where o.invoice_id = i.id and o.kind = 'invoice' and o.status in ('queued', 'sending')) as queued,
            i.status = 'open' or (i.status = 'paid' and i.client_credit_cents > 0 and i.amount_paid_cents = 0) as "canSend",
            coalesce(w.items, 0) as "left"
     from public.invoices i
     join public.invoice_index v on v.id = i.id
     join public.billing_settings s on s.workspace_id = i.workspace_id
     left join public.billing_run_left($1) w on w.matter_id = i.matter_id
     where i.billing_run_id = $1 and i.workspace_id = $2
     order by v.client_name, v.matter_number nulls last, v.matter_name, i.id`,
    [id, firmId],
  );
  return { ...run, createdAt: new Date(run.createdAt).toISOString(), invoices: invoices.map((i) => ({ ...i, totalCents: Number(i.totalCents), daysPastDue: Number(i.daysPastDue) })) };
}

export interface PastRun {
  id: string;
  throughDate: string;
  createdAt: string;
  createdByName: string | null;
  invoices: number;
  drafts: number;
  /** What its invoices come to, void ones left out. */
  totalCents: number;
}

/** The newest runs the reader can open. */
export async function pastRunsOn(q: Queryable, firmId: string): Promise<PastRun[]> {
  const found = await rows<PastRun>(
    q,
    `select r.id::text as id, r.through_date::text as "throughDate", r.created_at as "createdAt",
            (select p.display_name from public.profiles p where p.id = r.created_by) as "createdByName",
            n.invoices, n.drafts, n.cents as "totalCents"
     from public.billing_runs r
     join lateral (
       select count(*)::int as invoices, count(*) filter (where i.status = 'draft')::int as drafts,
              coalesce(sum(i.total_cents) filter (where i.status <> 'void'), 0)::bigint as cents
       from public.invoices i where i.billing_run_id = r.id
     ) n on n.invoices > 0
     where r.workspace_id = $1 order by r.created_at desc, r.id limit 20`,
    [firmId],
  );
  return found.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString(), totalCents: Number(r.totalCents) }));
}
