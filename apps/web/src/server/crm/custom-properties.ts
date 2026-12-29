import "server-only";
import { customColumns, customKey, customName, propertyKey, type ColumnSpec, type CustomProperty, type CustomPropertyType, type PropertyOption } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import type { RecordObject } from "./filters";
import { firmMembers } from "./members";

/** A firm's own property as Settings shows it: who last changed it, and the stamp an edit is checked against. */
export interface PropertyDefinition extends CustomProperty {
  /** Exactly as the database keeps it, to the microsecond: an edit says which version it changes. */
  updatedAt: string;
  updatedBy: string | null;
}

const COLUMNS = `d.id, d.object, d.key, d.label, d.type, d.options, d.group_name as "group", d.description, d.position,
  d.archived_at is not null as archived, d.updated_at::text as "updatedAt",
  coalesce(nullif(p.display_name, ''), p.email) as "updatedBy"`;
const FROM = "public.property_definitions d left join public.profiles p on p.id = d.updated_by";
const ORDER = "order by d.group_name = 'Custom properties' desc, d.group_name, d.position, lower(d.label)";

/** The firm's properties of one kind of record, archived ones too, in their groups' order. */
export function propertiesIn(q: Queryable, viewer: Viewer, object: RecordObject): Promise<PropertyDefinition[]> {
  return rows<PropertyDefinition>(q, `select ${COLUMNS} from ${FROM} where d.workspace_id = $1 and d.object = $2 ${ORDER}`, [viewer.firm.id, object]);
}

/** One property, as its reader may see it. */
export function propertyIn(q: Queryable, id: string): Promise<PropertyDefinition | null> {
  return row<PropertyDefinition>(q, `select ${COLUMNS} from ${FROM} where d.id = $1`, [id]);
}

/** Makes a property, keyed from its label and last in its group; its id, or null when the database didn't take it. The database decides who may. */
export async function addProperty(
  q: Queryable,
  firm: string,
  v: { object: RecordObject; label: string; type: CustomPropertyType; options: readonly PropertyOption[]; group: string; description: string | null },
): Promise<{ id: string; key: string } | null> {
  // A kind's keys are unique, archived ones included.
  const taken = (await rows<{ key: string }>(q, "select key from public.property_definitions where workspace_id = $1 and object = $2", [firm, v.object])).map((r) => r.key);
  return row<{ id: string; key: string }>(
    q,
    `insert into public.property_definitions (workspace_id, object, key, label, type, options, group_name, description, position)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8,
       (select coalesce(max(position), -1) + 1 from public.property_definitions where workspace_id = $1 and object = $2 and group_name = $7))
     returning id, key`,
    [firm, v.object, propertyKey(v.label, taken), v.label, v.type, JSON.stringify(v.options), v.group, v.description],
  );
}

/** The same for a page: Settings, the records and the index read a kind's properties once a request. */
export const firmProperties = cache(async (object: RecordObject): Promise<PropertyDefinition[]> => asViewer((q, viewer) => propertiesIn(q, viewer, object)));

/** The SQL for an index row's values of these properties alone, as `custom`. Each key is a live property's,
 *  held to ^[a-z][a-z0-9_]{0,39}$ by the database and by customKey, so it can't leave the literal naming it. */
export function customValuesSql(keys: readonly string[]): string {
  return keys.length ? `jsonb_build_object(${keys.map((k) => `'${k}', properties -> '${k}'`).join(", ")}) as custom` : "'{}'::jsonb as custom";
}

/** An option's value, as the database holds it (`^[a-z0-9][a-z0-9_]{0,59}$`): safe inside a quoted literal. */
const OPTION_VALUE = /^[a-z0-9][a-z0-9_]{0,59}$/;

/**
 * How a live property's values sort, as SQL over an index row's `properties`. Text sorts folded, as names do; numbers
 * and money by value; a date as its day; a choice in its options' order, archived ones in their places; a person by
 * their name, as the firm's people read. Anything that isn't a value of its type sorts as empty.
 */
function customSortSql(def: Pick<CustomProperty, "key" | "type" | "options">): string {
  const value = `properties ->> '${def.key}'`;
  switch (def.type) {
    case "text":
      return `private.fold(${value})`;
    case "number":
    case "money":
      return `case when jsonb_typeof(properties -> '${def.key}') = 'number' then (${value})::numeric end`;
    case "date":
      return `case when ${value} ~ '^\\d{4}-\\d{2}-\\d{2}$' then ${value} collate "C" end`;
    case "choice": {
      const values = def.options.map((o) => o.value).filter((v) => OPTION_VALUE.test(v));
      return values.length ? `array_position(array[${values.map((v) => `'${v}'`).join(", ")}]::text[], ${value})` : "null::int";
    }
    case "person":
      return `case when ${value} ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        (select private.fold(coalesce(nullif(p.display_name, ''), p.email)) from public.profiles p where p.id = (${value})::uuid) end`;
  }
}

/**
 * How each of the firm's own properties in a sort orders, by its name in the address ("properties.tier"): the live
 * ones of this kind alone. A sort on one archived since, or one the firm doesn't have, isn't in it, so it sorts nothing.
 */
export async function customOrderSql(q: Queryable, viewer: Viewer, object: RecordObject, sort: readonly { key: string }[]): Promise<ReadonlyMap<string, string>> {
  const asked = new Set(sort.map((s) => customKey(s.key)).filter((k): k is string => k !== null));
  if (!asked.size) return new Map();
  const live = (await propertiesIn(q, viewer, object)).filter((d) => !d.archived && asked.has(d.key) && customKey(customName(d.key)) === d.key);
  return new Map(live.map((d) => [customName(d.key), customSortSql(d)]));
}

/**
 * What an index reads of the firm's own properties for the columns it shows: the live ones among them, and just
 * their values. Never a record's `properties` whole, so an archived property's values, and those of any property
 * the table doesn't show, stay on the server.
 */
export async function shownCustomSql(q: Queryable, viewer: Viewer, object: RecordObject, cols: readonly ColumnSpec[] | null): Promise<string> {
  const asked = new Set((cols ?? []).map((c) => customKey(c.key)).filter((k): k is string => k !== null));
  if (!asked.size) return customValuesSql([]);
  const live = customColumns(await propertiesIn(q, viewer, object)).map((c) => customKey(c.key)!);
  return customValuesSql(live.filter((k) => asked.has(k)));
}

/** What an index offers of the firm's own properties: the live ones of its kind, and who a person property can be. */
export interface IndexProperties {
  defs: CustomProperty[];
  members: { value: string; label: string }[];
}

/** The same for a page, as the browser needs it: no one's stamps, and the firm's people only when a property is a person. */
export async function indexProperties(object: RecordObject): Promise<IndexProperties> {
  const defs = (await firmProperties(object))
    .filter((d) => !d.archived)
    .map(({ id, object, key, label, type, options, group, description, position, archived }): CustomProperty => ({
      id,
      object,
      key,
      label,
      type,
      options,
      group,
      description,
      position,
      archived,
    }));
  const members = defs.some((d) => d.type === "person") ? (await firmMembers()).map((m) => ({ value: m.id, label: m.name })) : [];
  return { defs, members };
}
