import type { CustomProperty, PropertyValue } from "@spector/core";
import { PROPERTIES, type PropertyDef } from "./properties";
import { customDef } from "./record-custom";

/*
 * The merge sheet's rows (Task 33): each value the other record holds differently from the kept one, with the
 * kept record's value picked unless it has none. What can't be picked says why: a client's name (the only one
 * in the firm, so it's the kept record's) and an archived option (the database refuses it). A value the other
 * doesn't hold isn't listed: a merge clears nothing.
 */

export type MergeObject = "client" | "person";
export type Pick = "kept" | "other";

/** What the rows read from one side. */
export interface MergeRowSide {
  name: string;
  values: Record<string, unknown>;
  custom: Record<string, unknown>;
}

export interface MergeRow {
  /** update_property's name for it; a person's name is "name", taking both its parts. */
  key: string;
  label: string;
  def: PropertyDef;
  kept: PropertyValue;
  other: PropertyValue;
  pickable: boolean;
  /** Why the other's value can't be picked. */
  note: string | null;
  /** The pick to start from. */
  pick: Pick;
}

const NAME: PropertyDef = { key: "name", label: "Name", input: "text" };

const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
const same = (a: unknown, b: unknown) => {
  if (empty(a) && empty(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  return JSON.stringify(a) === JSON.stringify(b);
};
const asValue = (v: unknown) => (v === undefined ? null : (v as PropertyValue));

function row(key: string, def: PropertyDef, kept: unknown, other: unknown, note: string | null = null): MergeRow | null {
  if (empty(other) || same(kept, other)) return null;
  const pickable = note === null;
  return { key, label: def.label, def, kept: asValue(kept), other: asValue(other), pickable, note, pick: pickable && empty(kept) ? "other" : "kept" };
}

export function mergeRows(object: MergeObject, kept: MergeRowSide, other: MergeRowSide, defs: readonly CustomProperty[]): MergeRow[] {
  const rows: (MergeRow | null)[] = [];
  if (object === "client") {
    rows.push(row("name", NAME, kept.name, other.name, "A client keeps its own name. To use this one, keep this record instead."));
    for (const def of PROPERTIES.client) {
      if (def.key !== "name") rows.push(row(def.key, def, kept.values[def.key], other.values[def.key]));
    }
  } else {
    rows.push(row("name", NAME, kept.name, other.name));
    for (const def of PROPERTIES.person) {
      if (def.key !== "first_name" && def.key !== "last_name") rows.push(row(def.key, def, kept.values[def.key], other.values[def.key]));
    }
  }
  for (const d of defs) {
    if (d.object !== object || d.archived) continue;
    const value = other.custom[d.key];
    const option = d.type === "choice" ? d.options.find((o) => o.value === value) : undefined;
    const note = option?.archived ? `${option.label} is an archived option, so it stays with ${other.name}.` : null;
    rows.push(row(`properties.${d.key}`, customDef(d), kept.custom[d.key], value, note));
  }
  return rows.filter((r): r is MergeRow => r !== null);
}

/** The keys merge_records takes from the other record: each pickable row picked as "other". */
export function takeFor(rows: readonly MergeRow[], picks: Readonly<Record<string, Pick>>): string[] {
  return rows.flatMap((r) => {
    if (!r.pickable || (picks[r.key] ?? r.pick) !== "other") return [];
    return r.key === "name" ? ["first_name", "last_name"] : [r.key];
  });
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "1 matter, 2 people and 3 tasks", from what's on the other record. */
export function movesText(object: MergeObject, counts: Record<string, number>): string | null {
  const words: [string, string, string][] =
    object === "client"
      ? [
          ["matters", "matter", "matters"],
          ["people", "person", "people"],
          ["activities", "note, call or meeting", "notes, calls and meetings"],
          ["tasks", "task", "tasks"],
          ["documents", "document", "documents"],
          ["emails", "email thread", "email threads"],
        ]
      : [
          ["parties", "role as a party on a matter", "roles as a party on matters"],
          ["activities", "note, call or meeting", "notes, calls and meetings"],
          ["tasks", "task", "tasks"],
        ];
  const parts = words.flatMap(([key, one, many]) => (counts[key] ? [counted(counts[key]!, one, many)] : []));
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
