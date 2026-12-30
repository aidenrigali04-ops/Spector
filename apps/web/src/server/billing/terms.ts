import "server-only";
import type { SignedTerms } from "@spector/brain";
import type { TermsDraft, TermsLine } from "@spector/core";
import { agreementPassages, partyNames } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { signedCopyOn, type AgreementReader } from "../agreements/queries";
import { row, rows } from "../sql";
import { LEFT } from "./prebill";

/*
 * What a draft and its signed agreement are, for Spector to find the agreement's billing terms in (M5, Slice 6b; the
 * feature is packages/brain/src/features/invoices/terms.ts). Read as the person asking, as the draft was last saved.
 */

/** As many agreements as are read: past these the newest say what was agreed. */
const MOST = 3;

/** The matter's signed agreements, or its client's own when it has none: what was agreed for this matter comes first. */
const SIGNED = `
  select a.id, a.title, a.matter_id is not null as "onMatter", a.completed_at
  from public.agreements a
  where a.workspace_id = $1 and a.status = 'completed' and a.deleted_at is null and a.sent_content is not null
    and (a.matter_id = $2 or (a.matter_id is null and a.client_id = $3
      and not exists (select 1 from public.agreements m where m.workspace_id = $1 and m.matter_id = $2 and m.status = 'completed' and m.deleted_at is null and m.sent_content is not null)))`;

/** Whether a matter has a signed agreement to compare a draft with. */
export const hasSignedTermsOn = async (q: Queryable, workspaceId: string, matterId: string, clientId: string): Promise<boolean> =>
  Boolean((await row<{ yes: boolean }>(q, `select exists (${SIGNED}) as yes`, [workspaceId, matterId, clientId]))?.yes);

/** What was agreed for a matter, to read: the newest first, one with no text left out, and those past the most that are read at once. */
export async function signedAgreementsOn(q: Queryable, reader: AgreementReader, of: { workspaceId: string; matterId: string; clientId: string }): Promise<{ agreements: SignedTerms[]; more: { id: string; title: string }[] }> {
  const signed = await rows<{ id: string; title: string; onMatter: boolean }>(q, `${SIGNED} order by a.completed_at desc nulls last, a.id limit 20`, [of.workspaceId, of.matterId, of.clientId]);
  const agreements: SignedTerms[] = [];
  for (const { id, title, onMatter } of signed.slice(0, MOST)) {
    const copy = await signedCopyOn(q, reader, id);
    if (!copy) continue;
    const { passages, fees } = agreementPassages(copy.sent.content, copy.sent.variables, partyNames(copy.agreement.recipients));
    // Its fee tables are compared by code alone (prebill.ts).
    if (fees) agreements.push({ id, title, onMatter, passages: passages.slice(0, fees) });
  }
  return { agreements, more: signed.slice(MOST).map(({ id, title }) => ({ id, title })) };
}

export interface TermsToCheck {
  matterId: string;
  clientId: string;
  draft: Omit<TermsDraft, "agreements">;
  /** The newest first. One with no text is left out. */
  agreements: SignedTerms[];
  /** Signed too, and more than are read at once. */
  more: { id: string; title: string }[];
}

/** Null when it isn't a draft the reader can see. */
export async function termsToCheckOn(q: Queryable, reader: AgreementReader, invoiceId: string): Promise<TermsToCheck | null> {
  const invoice = await row<{ workspaceId: string; matterId: string; clientId: string; increment: number; today: string }>(
    q,
    `select i.workspace_id as "workspaceId", i.matter_id as "matterId", i.client_id as "clientId", i.time_increment_minutes as increment, private.billing_today(i.workspace_id)::text as today
     from public.invoices i where i.id = $1 and i.status = 'draft'`,
    [invoiceId],
  );
  if (!invoice) return null;
  const { workspaceId, matterId, clientId, increment, today } = invoice;

  const lines = await rows<TermsLine>(
    q,
    `select l.kind, coalesce(l.entry_date, x.incurred_on)::text as "entryDate", l.timekeeper_id as "timekeeperId", l.timekeeper_name as "timekeeperName", m.role::text as "timekeeperRole",
            l.description, l.minutes, l.rate_cents::float8 as "rateCents", l.amount_cents::float8 as "amountCents", l.no_charge as "noCharge"
     from public.invoice_lines l
     left join public.expenses x on x.id = l.expense_id
     left join public.workspace_members m on m.workspace_id = l.workspace_id and m.user_id = l.timekeeper_id
     where l.invoice_id = $1 order by l.position`,
    [invoiceId],
  );
  // A discount and a credit for no line in particular are taken off the fees whole, so they're never said to be more than they are.
  const billed = await row<{ fees: number; flat: number }>(
    q,
    `select coalesce(sum(greatest(i.total_cents - i.tax_cents - (i.credited_cents - c.tax) - l.expenses, 0)), 0)::float8 as fees, coalesce(sum(l.flat), 0)::float8 as flat
     from public.invoices i
     cross join lateral (
       select coalesce(sum(l.amount_cents) filter (where l.kind = 'expense'), 0) as expenses, coalesce(sum(${LEFT}) filter (where l.kind = 'flat_fee'), 0) as flat
       from public.invoice_lines l where l.invoice_id = i.id
     ) l
     cross join lateral (select coalesce(sum(n.tax_cents), 0) as tax from public.credit_notes n where n.invoice_id = i.id and n.status = 'issued') c
     where i.matter_id = $1 and i.status <> 'void'`,
    [matterId],
  );

  return {
    matterId,
    clientId,
    draft: { today, increment, lines, feesCents: billed?.fees ?? 0, flatCents: billed?.flat ?? 0 },
    ...(await signedAgreementsOn(q, reader, { workspaceId, matterId, clientId })),
  };
}
