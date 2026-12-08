import "server-only";
import type { CustomProperty } from "@spector/core";
import type { Queryable } from "@spector/db";
import { cache } from "react";
import { asViewer, row, rows } from "@/server/sql";
import type { Viewer } from "@/server/viewer";
import type { RecordObject } from "./filters";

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

/** The same for a page: Settings, the records and the index read a kind's properties once a request. */
export const firmProperties = cache(async (object: RecordObject): Promise<PropertyDefinition[]> => asViewer((q, viewer) => propertiesIn(q, viewer, object)));
