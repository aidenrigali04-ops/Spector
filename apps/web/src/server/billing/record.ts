import "server-only";
import type { DisplayStatus } from "@spector/core";
import type { Queryable } from "@spector/db";
import type { RetainerRow } from "@/lib/billing-retainers";
import { asViewer, row, rows } from "@/server/sql";
import { matterBudgetOn, type MatterBudget } from "./budget";
import { hasClientCredit } from "./client-credit";
import { seesBillingOn } from "./invoices";
import { openRetainersOn } from "./retainers";
import { hasBillingRuns } from "./runs";

/*
 * What a client's or a matter's record says of its billing (M5, Slice 5b), beside its agreements: what is owed, what
 * isn't billed yet, the client's credit, and the newest invoices. Read as the member, so a matter they can't open is in
 * none of it.
 */

export interface RecordInvoice {
  id: string;
  /** Null for a draft. */
  number: string | null;
  status: DisplayStatus;
  daysPastDue: number;
  totalCents: number;
  /** The day it was issued or, for a draft, started. */
  on: string;
  matterName: string;
}

export interface RecordBilling {
  /** Due on every open invoice, and the part of it past its due date. */
  dueCents: number;
  overdueCents: number;
  overdueCount: number;
  /**
   * Recorded and on no invoice, to today. Null before the live database has billing runs, and where the reader could
   * bill none of it: on a matter they can only view.
   */
  unbilledCents: number | null;
  /** What the firm holds of the client's money as credit. Always 0 on a matter: the credit is the client's. */
  creditCents: number;
  invoices: RecordInvoice[];
  invoiceCount: number;
  /** A matter's fee budget. Null on a client, and before the live database has budgets. */
  budget: MatterBudget | null;
  /** Retainer requests still waiting for money. Null before the live database has them. */
  retainers: RetainerRow[] | null;
  /** Whether the reader can ask for one here: on a matter they can do more than view. */
  canAskRetainer: boolean;
}

const SHOWN = 5;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Null when the reader doesn't see billing, or can't open the record. */
export async function recordBillingOn(q: Queryable, firmId: string, kind: "client" | "matter", id: string): Promise<RecordBilling | null> {
  if (!UUID.test(id) || !(await seesBillingOn(q, firmId))) return null;
  const table = kind === "client" ? "clients" : "matters";
  if (!(await row(q, `select 1 from public.${table} r where r.id = $1 and r.workspace_id = $2`, [id, firmId]))) return null;
  const mine = kind === "client" ? "v.client_id = $1" : "v.matter_id = $1";
  const [owed, invoices, unbilled, credit, budget, retainers, asks] = await Promise.all([
    row<{ due: number; overdue: number; late: number; count: number }>(
      q,
      `select coalesce(sum(v.amount_due_cents) filter (where v.status = 'open'), 0)::float8 as due,
              coalesce(sum(v.amount_due_cents) filter (where v.display_status = 'past_due'), 0)::float8 as overdue,
              count(*) filter (where v.display_status = 'past_due')::int as late, count(*)::int as count
       from public.invoice_index v where ${mine} and v.workspace_id = $2`,
      [id, firmId],
    ),
    rows<RecordInvoice>(
      q,
      `select v.id::text as id, v.number, v.display_status as status, v.days_past_due::int as "daysPastDue", v.total_cents::float8 as "totalCents",
              coalesce(v.issued_on, (v.created_at at time zone w.timezone)::date)::text as "on", v.matter_name as "matterName"
       from public.invoice_index v join public.workspaces w on w.id = v.workspace_id
       where ${mine} and v.workspace_id = $2 order by v.created_at desc, v.id limit ${SHOWN}`,
      [id, firmId],
    ),
    hasBillingRuns(q).then((on) =>
      on
        ? row<{ cents: number }>(
            q,
            `select coalesce(sum(w.amount_cents), 0)::float8 as cents
             from public.matters m left join lateral private.run_work($2, private.billing_today($2), m.id) w on true
             where m.workspace_id = $2 and not private.views_matter_only(m.id) and ${kind === "client" ? "m.client_id" : "m.id"} = $1 having count(m.id) > 0`,
            [id, firmId],
          )
        : null,
    ),
    kind === "client" && (await hasClientCredit(q))
      ? row<{ cents: number }>(
          q,
          `select coalesce(sum(k.left_cents), 0)::float8 as cents from public.client_credits k join public.invoices i on i.id = k.invoice_id
           where i.client_id = $1 and k.workspace_id = $2 and not coalesce((to_jsonb(k) ->> 'held')::boolean, false)`,
          [id, firmId],
        )
      : undefined,
    kind === "matter" ? matterBudgetOn(q, id) : null,
    openRetainersOn(q, firmId, kind, id),
    kind === "matter" ? row<{ ok: boolean }>(q, `select m.status <> 'closed' and m.deleted_at is null and not private.views_matter_only(m.id) as ok from public.matters m where m.id = $1`, [id]) : null,
  ]);
  return {
    dueCents: owed?.due ?? 0,
    overdueCents: owed?.overdue ?? 0,
    overdueCount: owed?.late ?? 0,
    unbilledCents: unbilled ? unbilled.cents : null,
    creditCents: credit?.cents ?? 0,
    invoices,
    invoiceCount: owed?.count ?? 0,
    budget,
    retainers,
    canAskRetainer: retainers !== null && asks?.ok === true,
  };
}

export const recordBilling = (kind: "client" | "matter", id: string): Promise<RecordBilling | null> => asViewer((q, viewer) => recordBillingOn(q, viewer.firm.id, kind, id));
