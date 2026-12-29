import "server-only";
import type { CustomProperty, HubspotKind } from "@spector/core";
import type { Queryable } from "@spector/db";
import { lookAt, readAccount, type HubspotAccount, type HubspotLook } from "@/lib/integrations/hubspot";
import { withHubspot, type HubspotTrouble } from "@/lib/integrations/hubspot-reader";
import { asViewer, row, rows } from "@/server/sql";
import { administers, getViewer } from "@/server/viewer";
import { propertiesIn } from "./custom-properties";
import { KIND } from "./hubspot-import";
import { HUBSPOT_FILE } from "./imports";

/** What the "Bring in from HubSpot" page starts with. */
export interface HubspotSetup {
  account: HubspotAccount | null;
  looks: Record<HubspotKind, HubspotLook>;
  /** How many of each kind are in Spector already, of those this person can open: where an import left off. */
  here: Record<HubspotKind, number>;
  /** The firm's properties of each kind, archived ones too. */
  defs: Record<"client" | "person", CustomProperty[]>;
  /** Where this person's last HubSpot import put each column. */
  remembered: Record<HubspotKind, Record<string, string> | null>;
  /** Whether they add properties: owners and admins do. */
  canMake: boolean;
  timeZone: string;
  /** When this was read, by the database's clock: the records are read after it. */
  at: string;
}

/** How many of an account's records are a client or a person here now. */
export async function alreadyHere(q: Queryable, firm: string, account: HubspotAccount | null): Promise<Record<HubspotKind, number>> {
  if (!account) return { companies: 0, contacts: 0 };
  const found = await rows<{ kind: string; n: number }>(
    q,
    `select l.kind, count(distinct l.outside_id)::int as n
     from public.integration_links l
     left join public.clients c on c.id = l.client_id and c.deleted_at is null
     left join public.people p on p.id = l.person_id and p.deleted_at is null
     where l.workspace_id = $1 and l.tool = 'hubspot' and l.account = $2 and (c.id is not null or p.id is not null)
     group by l.kind`,
    [firm, account.id],
  );
  const of = (kind: string) => found.find((f) => f.kind === kind)?.n ?? 0;
  return { companies: of(KIND.companies), contacts: of(KIND.contacts) };
}

export async function hubspotSetup(): Promise<{ ok: true; setup: HubspotSetup } | { ok: false; why: HubspotTrouble | "not_allowed" }> {
  const viewer = await getViewer();
  // The database refuses anyone else's import; this says so before they've chosen anything.
  if (!administers(viewer.role) && viewer.role !== "attorney") return { ok: false, why: "not_allowed" };
  const [read, firm] = await Promise.all([
    withHubspot(async (deps) => {
      const [account, companies, contacts] = await Promise.all([readAccount(deps), lookAt(deps, "companies"), lookAt(deps, "contacts")]);
      return { account, looks: { companies, contacts } };
    }),
    asViewer(async (q, v) => {
      const last = async (kind: HubspotKind) =>
        (
          await row<{ mapping: Record<string, string> }>(
            q,
            "select r.mapping from public.import_runs r where r.workspace_id = $1 and r.created_by = $2 and r.file_name = $3 order by r.created_at desc limit 1",
            [v.firm.id, v.id, HUBSPOT_FILE[kind]],
          )
        )?.mapping ?? null;
      const defs = { client: await propertiesIn(q, v, "client"), person: await propertiesIn(q, v, "person") };
      const at = (await row<{ at: string }>(q, "select now() as at"))!.at;
      return { at, defs, remembered: { companies: await last("companies"), contacts: await last("contacts") } };
    }),
  ]);
  if (!read.ok) return read;
  const here = await asViewer((q, v) => alreadyHere(q, v.firm.id, read.data.account));
  return { ok: true, setup: { ...read.data, ...firm, here, canMake: administers(viewer.role), timeZone: viewer.firm.timezone } };
}
