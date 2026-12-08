import "server-only";
import { aboutKeys, type CustomProperty } from "@spector/core";
import { asViewer, row } from "@/server/sql";
import { firmProperties } from "./custom-properties";
import type { RecordObject } from "./filters";
import { recordLayout } from "./layouts";

/** A record's own properties as it shows them: what the firm keeps for its kind, which About shows, and its values. */
export interface RecordCustom {
  /** The kind's live properties, in their groups' order. */
  defs: CustomProperty[];
  /** The keys About shows, in order (see aboutKeys). */
  about: string[];
  /** The record's values of the live properties. An archived property's stay on the record, unshown. */
  values: Record<string, unknown>;
}

const TABLE: Record<RecordObject, string> = { client: "clients", person: "people", matter: "matters" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NONE: RecordCustom = { defs: [], about: [], values: {} };

/**
 * The firm's properties of a record's kind and the record's values of them, read as the viewer: a record
 * they can't read has none. Read beside the record itself, so an address that isn't a record reads nothing.
 */
export async function recordCustom(object: RecordObject, id: string): Promise<RecordCustom> {
  if (!UUID.test(id)) return NONE;
  const [all, layout, stored] = await Promise.all([
    firmProperties(object),
    recordLayout(object),
    asViewer((q, viewer) =>
      row<{ p: Record<string, unknown> | null }>(q, `select properties as p from public.${TABLE[object]} where workspace_id = $1 and id = $2`, [viewer.firm.id, id]),
    ),
  ]);
  const defs: CustomProperty[] = all
    .filter((d) => !d.archived)
    .map(({ id: defId, object: kind, key, label, type, options, group, description, position, archived }) => ({
      id: defId,
      object: kind,
      key,
      label,
      type,
      options,
      group,
      description,
      position,
      archived,
    }));
  const p = stored?.p ?? {};
  const values = Object.fromEntries(defs.filter((d) => Object.hasOwn(p, d.key)).map((d) => [d.key, p[d.key]]));
  return { defs, about: aboutKeys(defs, layout?.properties ?? null), values };
}
