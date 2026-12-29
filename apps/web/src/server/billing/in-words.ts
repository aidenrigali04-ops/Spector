import "server-only";
import { matterWords, type AlreadyBilled, type FeeTerms, type MatterToBill, type WorkToBill } from "@spector/core";
import type { Queryable } from "@spector/db";
import type { FlatFee } from "@/lib/billing-lists";
import type { WorkItem } from "@/lib/billing-time";
import { row, rows } from "../sql";
import { readFlatFeesOn } from "./lists";
import { LEFT } from "./prebill";
import { billingTodayOn, unbilledOn } from "./time";

/*
 * An invoice in words (M5, Slice 6e): the matters it may be for and the work it may bill, read as the person asking. What
 * the words come to is worked out in core (billing/in-words.ts). Nothing here writes.
 */

export interface MatterOnFile extends MatterToBill {
  /** As the matter lists of Invoices have it. */
  label: string;
  clientId: string;
  feeTerms: FeeTerms | null;
}

/** The matters an invoice can be started on (`billableMattersOn`), with every name each may go by. */
export async function mattersToBillOn(q: Queryable, firmId: string): Promise<MatterOnFile[]> {
  return rows<MatterOnFile>(
    q,
    `select m.id::text as id, coalesce(m.number, '') as number, m.name, c.name || ' · ' || m.name as label, c.id::text as "clientId", c.name as "clientName", m.fee_terms::text as "feeTerms",
            coalesce((select array_agg(a.alias order by a.alias) from public.name_aliases a where a.client_id = c.id), '{}') as also
     from public.matters m join public.clients c on c.id = m.client_id
     where m.workspace_id = $1 and m.status <> 'closed' and m.deleted_at is null and c.deleted_at is null and not private.views_matter_only(m.id)
     order by c.name, m.name`,
    [firmId],
  );
}

const toBill = (w: WorkItem): WorkToBill => ({
  id: w.id,
  kind: w.kind,
  day: w.day,
  who: w.personId ? { id: w.personId, name: w.personName ?? "Former member" } : null,
  words: w.description,
  minutes: w.minutes,
  cents: w.billable === "no_charge" ? 0 : w.amountCents,
  noCharge: w.billable === "no_charge",
});

/** As many of the firm's flat fees as are named to a model. */
const FEES = 20;
/** The firm's flat fees that a request may mean: the ones it shares a word with. */
export function feesMeant(words: string, fees: readonly FlatFee[]): FlatFee[] {
  const said = new Set(matterWords(words));
  return fees.filter((f) => matterWords(f.name).some((w) => said.has(w))).slice(0, FEES);
}

/** As many costs and flat fees of the matter's other invoices as are looked through. */
const BILLED = 500;

/** What an invoice on a matter could bill, what its others have billed already, and the newest draft it has. */
export async function billableOn(q: Queryable, firmId: string, matterId: string): Promise<{ work: WorkToBill[]; billed: AlreadyBilled[]; fees: FlatFee[]; draftId: string | null; today: string }> {
  const work = (await unbilledOn(q, firmId, matterId)).map(toBill);
  const fees = await readFlatFeesOn(q, firmId);
  // One on a void invoice, credited in full or at no charge isn't billed.
  const billed = await rows<AlreadyBilled>(
    q,
    `select l.kind::text as kind, l.description as words, l.amount_cents::float8 as cents, i.number
     from public.invoice_lines l join public.invoices i on i.id = l.invoice_id
     where i.workspace_id = $1 and i.matter_id = $2 and i.status <> 'void' and l.kind in ('expense', 'flat_fee') and not l.no_charge and ${LEFT} > 0
     order by i.created_at desc, i.id, l.position limit ${BILLED}`,
    [firmId, matterId],
  );
  const draft = await row<{ id: string }>(q, "select i.id::text as id from public.invoices i where i.workspace_id = $1 and i.matter_id = $2 and i.status = 'draft' order by i.created_at desc, i.id limit 1", [firmId, matterId]);
  return { work, billed, fees, draftId: draft?.id ?? null, today: await billingTodayOn(q, firmId) };
}
