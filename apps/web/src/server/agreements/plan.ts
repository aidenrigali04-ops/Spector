import "server-only";
import type { OfferedTemplate } from "@spector/brain";
import { blanksToAnswer, markupToDoc, templateParts, type PMDoc } from "@spector/core/agreements";
import type { Queryable, SpectorDb } from "@spector/db";
import { textsNamingWhoDeclinedAi } from "@/server/ai/consent";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer, rows } from "@/server/sql";
import { clientForAgreementOn, type AgreementReader } from "./queries";

/*
 * What a new agreement is planned from (AI in Agreements, part 6): the firm's templates, its own first and Spector's
 * starters after them, as the person asking may read them. No record, no note and no earlier agreement. What goes into the
 * draft is the template itself, by the same action as one picked by hand (`create_agreement`).
 */

/** The most that are read for one request. Each is sent by name, and as many with their text as there's room for (packages/brain/src/features/agreements/plan.ts). */
const READ = 200;

async function templatesOn(q: Queryable, reader: AgreementReader, id: string | null): Promise<OfferedTemplate[]> {
  const found = await rows<{ id: string; name: string; about: string; source: string; body: string; content: PMDoc | null }>(
    q,
    // The firm's own that were used last come first: they're the likeliest, should the firm keep more than fit.
    `select t.id, t.name, coalesce(t.description, '') as about, t.source, t.body, t.content from public.agreement_templates t
     where (t.workspace_id is null or t.workspace_id = $1) and ($2::uuid is null or t.id = $2)
     order by t.workspace_id is null, (select max(a.created_at) from public.agreements a where a.template_id = t.id and a.workspace_id = $1) desc nulls last, t.name, t.id limit $3`,
    [reader.firm.id, id, READ],
  );
  return found.map(({ id, name, about, source, body, content }) => {
    const doc = content ?? markupToDoc(body);
    return { id, name, about, by: source === "firm" ? "firm" : "starter", parts: templateParts(doc), blanks: blanksToAnswer(doc) };
  });
}

/** What a template says, all of it, to look for a name in. */
const saysOf = (t: OfferedTemplate) => [t.name, t.about, ...t.parts.flatMap((p) => [p.title, p.text])].join("\n");

/**
 * The templates a plan may be made from: one, when the lawyer chose it. One that names a client who declined AI use is
 * left out, as saved from an agreement of theirs it may.
 */
export async function templatesToPlanFrom(db: SpectorDb, firmId: string, chosen: string | null): Promise<OfferedTemplate[]> {
  const all = await asViewer((q, viewer) => templatesOn(q, viewer, chosen));
  const naming = await textsNamingWhoDeclinedAi(db, firmId, all.map(saysOf), "asClient");
  return all.filter((t) => !naming.has(saysOf(t)));
}

export interface PlannedFor {
  client: string;
  /** The names that say whose it is, and nothing of what it's to say. */
  known: string[];
}

/** Whose agreement it's to be. Null when the client, or the matter, isn't theirs to read; `view` when they can only look. */
export async function plannedFor(clientId: string, matterId: string | null): Promise<PlannedFor | "view" | null> {
  const found = await asViewer(async (q, viewer) => {
    const about = await clientForAgreementOn(q, viewer, clientId);
    return about && { ...about, firm: viewer.firm.name };
  });
  if (!found) return null;
  // Its matters are those they can work on.
  const matter = matterId ? found.matters.find((m) => m.id === matterId) : null;
  if (matter === undefined) return null;
  if (!matter && (await viewOnly("client", clientId))) return "view";
  return { client: found.client.name, known: [...(matter ? [matter.title, matter.number] : []), ...found.people.map((p) => p.name), found.firm] };
}
