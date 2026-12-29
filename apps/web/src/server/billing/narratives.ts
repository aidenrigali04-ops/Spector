import "server-only";
import type { NarrativeLine } from "@spector/brain";
import type { Queryable } from "@spector/db";
import { row, rows } from "../sql";

/*
 * The descriptions of a draft's time lines, for Spector to better (M5, Slice 6d; the feature is
 * packages/brain/src/features/invoices/narratives.ts). Read as the person asking, as the draft was last saved, and
 * nothing but the words: no hours, day, person or rate.
 */

/** The time lines past `after` that have words, by their place on the draft. Null when it isn't a draft the reader can see. */
export async function narrativesOn(q: Queryable, invoiceId: string, after: number): Promise<{ matterId: string; clientId: string; lines: NarrativeLine[] } | null> {
  const invoice = await row<{ matterId: string; clientId: string }>(q, `select i.matter_id::text as "matterId", i.client_id::text as "clientId" from public.invoices i where i.id = $1 and i.status = 'draft'`, [invoiceId]);
  if (!invoice) return null;
  const lines = await rows<NarrativeLine>(
    q,
    `select l.n, l.description as words
     from (select kind, description, row_number() over (order by position)::int as n from public.invoice_lines where invoice_id = $1) l
     where l.kind = 'time' and btrim(l.description) <> '' and l.n > $2 order by l.n`,
    [invoiceId, after],
  );
  return { ...invoice, lines };
}
