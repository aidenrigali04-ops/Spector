import "server-only";
import { formatMoney } from "@spector/core";
import { recordFieldOf, type BlankValue, type DocBlank } from "@spector/core/docs";
import type { Queryable } from "@spector/db";
import { row } from "@/server/sql";
import { fromPagesOn } from "@/server/docs/fill";
import type { AgreementDetail, AgreementReader } from "./queries";

/*
 * Filling in a draft (AI in Agreements, part 5): the blanks that the client's page, the matter's, the draft's own
 * recipients and the firm's rates answer, with no model. The rest go to the client's records (api/agreements/[id]/fill).
 * Read as the person asking: a rate they may not see isn't there.
 */

const RATE = "Fee.HourlyRate";
const asksRate = ({ key, asks }: DocBlank) => (key ? key === RATE : asks.toLowerCase() === "hourly rate");

/** What the lawyer who leads it charges an hour: for the matter, else for the client, else as a rule. Null when none is set, or they may not see it. */
async function leadRateOn(q: Queryable, reader: AgreementReader, { client_id, matter_id }: Pick<AgreementDetail, "client_id" | "matter_id">): Promise<BlankValue | null> {
  const rate = await row<{ cents: number; name: string; scope: "matter" | "client" | "all" }>(
    q,
    `select r.rate_cents::float8 as cents, coalesce(nullif(p.display_name, ''), p.email, 'The lead lawyer') as name,
       case when r.matter_id is not null then 'matter' when r.client_id is not null then 'client' else 'all' end as scope
     from public.billing_rates r left join public.profiles p on p.id = r.timekeeper_id
     where r.workspace_id = $1 and r.effective_from <= private.billing_today($1)
       and r.timekeeper_id = coalesce(
         (select m.lead_id from public.matters m where m.id = $3 and m.workspace_id = $1),
         (select c.responsible_id from public.clients c where c.id = $2 and c.workspace_id = $1))
       and (r.matter_id = $3 or (r.matter_id is null and r.client_id = $2) or (r.matter_id is null and r.client_id is null))
     order by (r.matter_id is not null) desc, (r.client_id is not null) desc, r.effective_from desc limit 1`,
    [reader.firm.id, client_id, matter_id],
  );
  if (!rate) return null;
  // Whose rate the blank means, only the text tells.
  const look = `${rate.name}’s rate${rate.scope === "all" ? "" : ` for this ${rate.scope}`}`;
  return { text: `${formatMoney(rate.cents).replace(/\.00$/, "")} per hour`, from: null, also: [], look };
}

/** For each blank, what's on those pages for it: more than one when they don't agree, and none for one that none of them answers. */
export async function onPagesOn(q: Queryable, reader: AgreementReader, agreement: AgreementDetail, blanks: readonly DocBlank[]): Promise<BlankValue[][]> {
  const { client_id, client_name, matter_id, matter_number, matter_title, recipients } = agreement;
  // One that's for the day it's signed is nobody's to look up.
  const looked = blanks.map((b) => (b.byHand ? { ...b, key: undefined, asks: "" } : b));
  const pages = await fromPagesOn(q, reader, { client: { id: client_id, name: client_name }, matter: matter_id ? { id: matter_id, number: matter_number ?? "", title: matter_title ?? "" } : null }, looked);
  const rate = looked.some(asksRate) ? await leadRateOn(q, reader, agreement) : null;
  // The client is a template's "client", or the first party where both sides are one, as when it was made (createAgreementOn).
  const signer = recipients.find((r) => r.role_key === "client" || r.role_key === "party_a");
  return looked.map((b, i) => {
    if (asksRate(b)) return rate ? [rate] : [];
    const page = pages[i];
    // Who signs for the client is settled in the draft, and may not be the first person on the client's page.
    const key = recordFieldOf(b);
    const theirs = key === "Contact.Name" ? signer?.name : key === "Contact.Email" ? signer?.email : undefined;
    if (theirs?.trim() && theirs.trim() !== page?.text) return [{ text: theirs.trim(), from: null, also: [], look: "They sign for the client here" }, ...(page ? [page] : [])];
    return page ? [page] : [];
  });
}
