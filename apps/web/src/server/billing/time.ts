import "server-only";
import type { Queryable } from "@spector/db";
import type { RateRow, TimeMatter, TimerState, WorkItem } from "@/lib/billing-time";
import { row, rows } from "@/server/sql";

/*
 * M5, Slice 2a: the reads behind Time, Expenses, Rates and the timer, as the signed-in member. Row-level security
 * decides what they see: everyone their own work, and the matter's work for whoever sees billing and can open it.
 */

const WORK_SELECT = `
  w.kind, w.id::text as id, w.matter_id::text as "matterId", m.number as "matterNumber", m.name as "matterName",
  c.name as "clientName", w.person_id::text as "personId", w.person_name as "personName", w.day::text as day,
  w.minutes, w.quantity, w.rate_cents::float8 as "rateCents", w.amount_cents::float8 as "amountCents",
  w.description, w.billable, w.expense_type as "expenseType", (w.receipt_path is not null) as "hasReceipt",
  te.task_code as "taskCode", te.activity_code as "activityCode",
  w.state, w.invoice_id::text as "invoiceId", w.invoice_number as "invoiceNumber", w.version`;
const WORK_FROM = `
  from public.work_items w
  join public.matters m on m.id = w.matter_id
  join public.clients c on c.id = w.client_id
  left join public.time_entries te on w.kind = 'time' and te.id = w.id`;

/** Work between two days (inclusive), one person's or everyone's the reader can see, newest day first. */
export function workItemsOn(
  q: Queryable,
  firmId: string,
  opts: { from: string; to: string; person: string | null; kind?: "time" | "expense" },
): Promise<WorkItem[]> {
  return rows<WorkItem>(
    q,
    `select ${WORK_SELECT}, private.views_matter_only(w.matter_id) as "viewOnly" ${WORK_FROM}
     where w.workspace_id = $1 and w.day between $2::date and $3::date
       and ($4::uuid is null or w.person_id = $4::uuid) and ($5::text is null or w.kind = $5)
     order by w.day desc, w.created_at desc`,
    [firmId, opts.from, opts.to, opts.person, opts.kind ?? null],
  );
}

/** A matter's work that can go on an invoice and isn't on one: billable or no-charge time, and expenses. */
export function unbilledOn(q: Queryable, firmId: string, matterId: string): Promise<WorkItem[]> {
  return rows<WorkItem>(
    q,
    `select ${WORK_SELECT} ${WORK_FROM}
     where w.workspace_id = $1 and w.matter_id = $2 and w.state = 'unbilled' and w.billable <> 'non_billable'
     order by w.kind desc, w.day, w.created_at`,
    [firmId, matterId],
  );
}

/** The matters the reader can record time on: the ones they can work on that aren't closed. */
export function timeMattersOn(q: Queryable, firmId: string): Promise<TimeMatter[]> {
  return rows<TimeMatter>(
    q,
    `select m.id::text as id, m.number, m.name, c.name as "clientName"
     from public.matters m join public.clients c on c.id = m.client_id
     where m.workspace_id = $1 and m.deleted_at is null and m.status::text <> 'closed' and private.can_read_matter(m.id) and not private.views_matter_only(m.id)
     order by c.name, m.number nulls last, m.name`,
    [firmId],
  );
}

/** Which of these matters ask for task codes on their time: litigation, bankruptcy, and any of a client that is billed by LEDES file. */
export async function takesCodesOn(q: Queryable, matterIds: string[]): Promise<string[]> {
  // The live database learns this a few minutes after the code does.
  if (matterIds.length === 0 || !(await row<{ on: boolean }>(q, `select to_regprocedure('private.matter_takes_codes(uuid)') is not null as "on"`))?.on) return [];
  return (await rows<{ id: string }>(q, "select x::text as id from unnest($1::uuid[]) x where private.matter_takes_codes(x)", [matterIds])).map((r) => r.id);
}

/** Whether the reader records time at this firm (everyone but staff). */
export async function recordsTimeOn(q: Queryable, firmId: string): Promise<boolean> {
  return (await row<{ ok: boolean }>(q, "select private.records_time($1) as ok", [firmId]))?.ok === true;
}

/** Whether the reader sets rates (admins and the owner). */
export async function setsRatesOn(q: Queryable, firmId: string): Promise<boolean> {
  return (await row<{ ok: boolean }>(q, "select private.is_workspace_admin($1) as ok", [firmId]))?.ok === true;
}

/** The reader's own timer, or null. */
export function timerOn(q: Queryable): Promise<TimerState | null> {
  return row<TimerState>(
    q,
    `select t.matter_id::text as "matterId", concat_ws(' · ', m.number, m.name) as "matterLabel", t.narrative,
       t.run_started_at is not null as running, private.timer_seconds(t) as "elapsedSeconds", now() as "readAt"
     from public.timers t join public.matters m on m.id = t.matter_id
     where t.user_id = (select auth.uid())`,
  ).then((t) => (t ? { ...t, readAt: new Date(t.readAt).toISOString() } : null));
}

/** The rates the reader can read: each timekeeper's default, client and matter rates, newest first. */
export function ratesOn(q: Queryable, firmId: string): Promise<RateRow[]> {
  return rows<RateRow>(
    q,
    `select r.id::text as id, r.timekeeper_id::text as "timekeeperId",
       coalesce(nullif(p.display_name, ''), p.email, 'Former member') as "timekeeperName",
       case when r.matter_id is not null then 'matter' when r.client_id is not null then 'client' else 'default' end as scope,
       coalesce(r.matter_id, r.client_id)::text as "scopeId",
       coalesce(nullif(concat_ws(' · ', m.number, m.name), ''), c.name) as "scopeName",
       r.rate_cents::float8 as "rateCents", r.effective_from::text as "effectiveFrom"
     from public.billing_rates r
     left join public.profiles p on p.id = r.timekeeper_id
     left join public.matters m on m.id = r.matter_id
     left join public.clients c on c.id = r.client_id
     where r.workspace_id = $1
     order by 3, (r.matter_id is not null), (r.client_id is not null), r.effective_from desc`,
    [firmId],
  );
}

/** The firm's clients, for a client rate. */
export function rateClientsOn(q: Queryable, firmId: string): Promise<{ id: string; name: string }[]> {
  return rows(q, "select c.id::text as id, c.name from public.clients c where c.workspace_id = $1 and c.deleted_at is null order by c.name", [firmId]);
}

/** Today on the firm's billing clock. */
export async function billingTodayOn(q: Queryable, firmId: string): Promise<string> {
  return (await row<{ d: string }>(q, "select private.billing_today($1)::text as d", [firmId]))!.d;
}
