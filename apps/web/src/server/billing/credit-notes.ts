import "server-only";
import type { Queryable } from "@spector/db";
import type { CreditNote } from "@/lib/billing";
import { row, rows } from "@/server/sql";

/*
 * An invoice's credit notes (M5, slice 4a), read as the member: the database shows each one to whoever sees its
 * invoice.
 */

/** Whether the live database has credit notes yet: a deploy's code is on for a few minutes before its migration. */
export async function hasCreditNotes(q: Queryable): Promise<boolean> {
  return (await row<{ on: boolean }>(q, `select to_regclass('public.credit_notes') is not null as "on"`))?.on === true;
}

/** An invoice's credit notes in the order they were issued, void ones too. */
export async function readCreditNotesOn(q: Queryable, invoiceId: string): Promise<CreditNote[]> {
  if (!(await hasCreditNotes(q))) return [];
  const found = await rows<CreditNote>(
    q,
    `select n.id::text as id, n.number, n.status, n.reason, n.note, n.total_cents::float8 as "totalCents",
            coalesce((to_jsonb(n) ->> 'tax_cents')::float8, 0) as "taxCents",
            coalesce((to_jsonb(n) ->> 'refunded_cents')::float8, 0) as "refundedCents",
            coalesce((to_jsonb(n) ->> 'kept_cents')::float8, 0) as "keptCents",
            coalesce((to_jsonb(n) ->> 'credit_back_cents')::float8, 0) as "creditBackCents", n.issued_on::text as "issuedOn",
            (select p.display_name from public.profiles p where p.id = n.issued_by) as "issuedByName",
            n.void_reason as "voidReason", n.pdf_path is not null as "hasPdf",
            (select coalesce(jsonb_agg(jsonb_build_object('invoiceLineId', l.invoice_line_id, 'description', l.description, 'amountCents', l.amount_cents)
                                       order by l.position), '[]'::jsonb)
             from public.credit_note_lines l where l.credit_note_id = n.id) as lines
     from public.credit_notes n where n.invoice_id = $1 order by n.sequence`,
    [invoiceId],
  );
  return found.map((n) => ({ ...n, totalCents: Number(n.totalCents), lines: n.lines.map((l) => ({ ...l, amountCents: Number(l.amountCents) })) }));
}
