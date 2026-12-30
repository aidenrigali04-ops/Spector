import "server-only";
import { customKey, importFields, isEditable, sameDetail, type PropertyValue } from "@spector/core";
import type { Queryable } from "@spector/db";
import { connectableTool } from "@/lib/integrations/settings";
import { rows } from "@/server/sql";
import { firmPeople, liveProperties } from "./imports";
import { said } from "./hubspot-import";

/*
 * The details of the firm's clients and people that aren't what HubSpot last gave for them: somebody changed or cleared one
 * here, or an import left Spector's own. Not those someone has chosen to keep. Read as the signed-in person from what the imports and checks kept
 * (integration_links.seen), so HubSpot isn't asked, and a record they can't open or can only view isn't listed.
 */

export interface HubspotDifference {
  object: "client" | "person";
  id: string;
  /** The record's name. */
  name: string;
  property: string;
  label: string;
  /** What Spector has and what HubSpot gave, as they're kept. */
  from: PropertyValue;
  to: PropertyValue;
  /** The same, as they're shown; null where Spector has nothing. */
  ours: string | null;
  theirs: string;
}

/** The most that are read, of each kind: more than a list shows, since some are only written another way. */
const SCAN = 2000;

const NAME = { client: "r.name", person: "concat_ws(' ', r.first_name, r.last_name)" } as const;
const TABLE = { client: "clients", person: "people" } as const;

/** What keeping Spector's own is dismissed with, as `hubspot:<property>`: it's listed again when either one changes. */
type Kept = { ours: PropertyValue; theirs: PropertyValue };

/** Null where nothing has come in from HubSpot, or it's off here. `limited`: there may be more than are listed. */
export async function hubspotDifferences(q: Queryable, firm: string): Promise<{ rows: HubspotDifference[]; limited: boolean } | null> {
  if (!connectableTool("hubspot", process.env)) return null;
  const [any] = await rows<{ any: boolean }>(q, "select exists (select 1 from public.integration_links where workspace_id = $1 and tool = 'hubspot') as any", [firm]);
  if (!any!.any) return null;
  const people = new Map((await firmPeople(q, firm)).map((p) => [p.id, p.name]));
  const kept = new Map(
    (await rows<{ at: string; value: Kept }>(q, "select record_id || ' ' || issue as at, value from public.data_quality_dismissals where workspace_id = $1 and issue like 'hubspot:%'", [firm])).map((d) => [d.at, d.value]),
  );
  const out: HubspotDifference[] = [];
  let limited = false;
  // Straight after a big import the database takes both tables for nearly empty, and would read every client again for each
  // link. Without nested loops it reads each of them once. The functions that say who may open a client can keep a plan made
  // meanwhile for the whole connection: they only look up single rows, so it costs nothing, but a bigger join in one would.
  const [{ loops }] = (await rows<{ loops: string }>(q, "select current_setting('enable_nestloop') as loops")) as [{ loops: string }];
  const nested = (as: string) => q.query("select set_config('enable_nestloop', $1, true)", [as]);
  for (const object of ["client", "person"] as const) {
    await nested("off");
    const found = await rows<{ id: string; name: string; property: string; ours: PropertyValue; theirs: PropertyValue[] }>(
      q,
      // One client may be two of HubSpot's companies: it differs only when it has neither one's. `offset 0` keeps each record
      // read into jsonb once, not once for every detail.
      `select r.id, r.name, e.key as property, now.v as ours, jsonb_agg(e.value order by l.created_at, l.id) as theirs
       from public.integration_links l
       join (select r.id, ${NAME[object]} as name, r.name_folded, to_jsonb(r) as j from public.${TABLE[object]} r where r.workspace_id = $1 and r.deleted_at is null offset 0) r on r.id = l.${object}_id
       cross join lateral jsonb_each(l.seen) e (key, value)
       cross join lateral (select coalesce(case when e.key like 'properties.%' then r.j -> 'properties' -> substr(e.key, 12) else r.j -> e.key end, 'null'::jsonb) as v) now
       where l.workspace_id = $1 and l.tool = 'hubspot' and l.${object}_id is not null
       group by r.id, r.name, r.name_folded, e.key, now.v
       having not bool_or(e.value = now.v)
       order by r.name_folded, r.id, e.key
       limit ${SCAN}`,
      [firm],
    );
    await nested(loops);
    limited ||= found.length === SCAN;
    const viewed = new Set(object === "client" && found.length ? (await rows<{ id: string }>(q, "select i as id from private.view_only_among('client', $1::uuid[]) i", [[...new Set(found.map((f) => f.id))]])).map((v) => v.id) : []);
    const fields = new Map(importFields(object, await liveProperties(q, firm, object)).map((f) => [f.key, f]));
    for (const { id, name, property, ours, theirs } of found) {
      const field = fields.get(property);
      // A property that's archived since, or that nobody edits by hand.
      if (!field || viewed.has(id) || !(isEditable(object, property) || customKey(property))) continue;
      const [to] = theirs as [PropertyValue];
      if (theirs.some((t) => sameDetail(property, t, ours))) continue;
      const stays = kept.get(`${id} hubspot:${property}`);
      if (stays && sameDetail(property, stays.theirs, to) && sameDetail(property, stays.ours, ours)) continue;
      out.push({ object, id, name, property, label: field.label, from: ours, to, ours: sameDetail(property, ours, null) ? null : said(field, ours, people), theirs: said(field, to, people) });
    }
  }
  return { rows: out, limited };
}
