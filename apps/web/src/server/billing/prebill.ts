import "server-only";
import { prebillFindings, type BilledLine, type PrebillAgreement, type PrebillEvent, type PrebillFinding, type PrebillLine } from "@spector/core";
import { feeRows } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { row, rows } from "../sql";

/*
 * What a draft is checked against before it goes out (M5, Slice 6; the rules are in core/billing/prebill.ts): the
 * matter's other invoices, the rates on file, the calendar and the signed agreement. Everything is read as the person
 * asking, on this draft's matter alone, so what they can't open is simply not compared. No model is called.
 */

/** What an invoice line still bills once its credit notes are taken off. */
const LEFT = `l.amount_cents - coalesce((
  select sum(c.amount_cents) from public.credit_note_lines c join public.credit_notes n on n.id = c.credit_note_id and n.status = 'issued'
  where c.invoice_line_id = l.id), 0)`;

/** The findings on a draft, or null when it isn't a draft the reader can see. */
export async function prebillCheckOn(q: Queryable, invoiceId: string): Promise<PrebillFinding[] | null> {
  const draft = await row<{ workspaceId: string; matterId: string; clientId: string; closedOn: string | null; today: string }>(
    q,
    `select i.workspace_id as "workspaceId", i.matter_id as "matterId", i.client_id as "clientId", m.closed_on::text as "closedOn", private.billing_today(i.workspace_id)::text as today
     from public.invoices i join public.matters m on m.id = i.matter_id where i.id = $1 and i.status = 'draft'`,
    [invoiceId],
  );
  if (!draft) return null;
  const { workspaceId, matterId, clientId } = draft;

  const lines = await rows<PrebillLine>(
    q,
    `select l.kind, coalesce(l.entry_date, x.incurred_on)::text as "entryDate", l.timekeeper_id as "timekeeperId", l.timekeeper_name as "timekeeperName", l.description, l.minutes,
            l.rate_cents::float8 as "rateCents", l.amount_cents::float8 as "amountCents", l.no_charge as "noCharge",
            case when l.kind = 'time' and l.timekeeper_id is not null
                 then private.rate_for(l.workspace_id, l.timekeeper_id, $2, coalesce(l.entry_date, $3::date))::float8 end as "rateOnFileCents",
            coalesce(s.state = 'canceled', false) as "meetingCanceled"
     from public.invoice_lines l
     left join public.expenses x on x.id = l.expense_id
     left join public.time_entries t on t.id = l.time_entry_id
     left join public.meeting_sessions s on s.id = t.meeting_id
     where l.invoice_id = $1 order by l.position`,
    [invoiceId, matterId, draft.today],
  );

  const days = [...new Set(lines.flatMap((l) => l.entryDate ?? []))];

  // A void invoice bills nothing, one that was revised included, and a line credited in full was given back.
  const billed = `from public.invoice_lines l join public.invoices i on i.id = l.invoice_id left join public.expenses x on x.id = l.expense_id
     where i.matter_id = $1 and i.id <> $2 and i.status <> 'void' and not l.no_charge and ${LEFT} > 0`;
  const elsewhere = await rows<BilledLine>(
    q,
    `select i.id as "invoiceId", i.number, l.kind, coalesce(l.entry_date, x.incurred_on)::text as "entryDate", l.timekeeper_id as "timekeeperId", l.description, l.minutes, l.amount_cents::float8 as "amountCents"
     ${billed} and l.kind in ('time', 'expense') and coalesce(l.entry_date, x.incurred_on) = any ($3::date[])
     order by i.issued_on desc nulls last, i.id, l.position`,
    [matterId, invoiceId, days],
  );
  const flat = await row<{ cents: number }>(q, `select coalesce(sum(${LEFT}), 0)::float8 as cents ${billed} and l.kind = 'flat_fee'`, [matterId, invoiceId]);

  const events = await rows<PrebillEvent>(
    q,
    `select e.kind, e.title, coalesce(e.start_date, (e.starts_at at time zone e.time_zone)::date)::text as day, e.deleted_at is not null as deleted
     from public.events e
     where e.workspace_id = $1 and e.matter_id = $2 and e.kind in ('hearing', 'deposition', 'consultation')
       and coalesce(e.start_date, (e.starts_at at time zone e.time_zone)::date) = any ($3::date[])
     order by e.created_at, e.id`,
    [workspaceId, matterId, days],
  );

  const agreements = await rows<Omit<PrebillAgreement, "fees"> & { tables: unknown }>(
    q,
    `select a.id, a.title, a.status = 'completed' as signed, a.matter_id is not null as "onMatter",
            case when a.status = 'completed' then coalesce((
              select jsonb_agg(x #> '{attrs,rows}')
              from jsonb_array_elements(case when jsonb_typeof(a.sent_content -> 'content') = 'array' then a.sent_content -> 'content' else '[]'::jsonb end) x
              where x ->> 'type' = 'agreementFeeTable'), '[]'::jsonb) end as tables
     from public.agreements a
     where a.workspace_id = $1 and (a.matter_id = $2 or (a.matter_id is null and a.client_id = $3)) and a.deleted_at is null
       and (a.status = 'completed' or (a.status in ('sent', 'viewed') and (a.expires_at is null or a.expires_at > now())))
     order by a.matter_id is null, a.completed_at desc nulls last, a.sent_at desc, a.id limit 20`,
    [workspaceId, matterId, clientId],
  );

  return prebillFindings({
    today: draft.today,
    lines,
    elsewhere,
    closedOn: draft.closedOn,
    events,
    agreements: agreements.map(({ tables, ...a }) => ({ ...a, fees: Array.isArray(tables) ? tables.flatMap(feeRows) : [] })),
    flatElsewhereCents: flat?.cents ?? 0,
  });
}
