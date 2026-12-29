import "server-only";
import type { Queryable } from "@spector/db";
import { rows } from "@/server/sql";

/** A record in a tool the firm connected that is this client or person: they came in from it, or it's them there too. */
export interface OutsideRecord {
  id: string;
  kind: "company" | "contact";
  /** The import made the client or person. If not, Spector had them. */
  made: boolean;
  /** Its page in the tool. */
  url: string;
}

/** How HubSpot's own addresses say what a record is. */
const HUBSPOT_TYPE = { company: "0-2", contact: "0-1" } as const;

/** The one they came in from first, then the oldest. */
export async function outsideRecords(q: Queryable, object: "client" | "person", id: string): Promise<OutsideRecord[]> {
  const found = await rows<{ id: string; kind: "company" | "contact"; made: boolean; host: string; account: string; outside_id: string }>(
    q,
    `select id, kind, made, host, account, outside_id from public.integration_links where ${object}_id = $1 order by made desc, created_at, id`,
    [id],
  );
  return found.map(({ id, kind, made, host, account, outside_id }) => ({ id, kind, made, url: `https://${host}/contacts/${account}/record/${HUBSPOT_TYPE[kind]}/${outside_id}` }));
}
