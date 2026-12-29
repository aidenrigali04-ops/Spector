import { usPhone } from "../data-quality";
import type { PropertyValue } from "../properties";
import type { ImportObject } from "./fields";
import { columnSource, hubspotColumns, type CellReader, type ColumnChoice, type HubspotColumn, type HubspotKind, type HubspotProperty } from "./hubspot";

/*
 * Keep up to date: what a change in HubSpot does to the client or person it came in as. HubSpot's value is taken only
 * where Spector still has the one HubSpot gave before, so nothing anyone has typed, changed or cleared here is written over.
 */

/** What someone brought in of a kind, as it's kept: enough to read a changed record the way the import did. */
export interface HubspotChosen {
  object: ImportObject;
  /** Each column's HubSpot property (columnSource), and the property here it goes to. */
  columns: readonly { source: string; key: string }[];
  stages: CellReader["stages"];
  /** From when one made in HubSpot is new to them: when they last looked through these stages. */
  at?: string;
}

/** What says who a record is, and a person's client: an import never changes these on one Spector has. */
const HELD: ReadonlySet<string> = new Set(["name", "kind", "first_name", "last_name", "client"]);

/** The columns someone chose, from HubSpot's properties as they are now. One HubSpot no longer has is left out. */
export function chosenColumns(kind: HubspotKind, chosen: HubspotChosen, properties: readonly HubspotProperty[]): { column: HubspotColumn; choice: ColumnChoice }[] {
  const bySource = new Map(hubspotColumns(kind, chosen.object, properties).map((c) => [columnSource(c), c]));
  return chosen.columns.flatMap(({ source, key }) => {
    const column = bySource.get(source);
    return column ? [{ column, choice: { to: "property" as const, key } }] : [];
  });
}

type Values = Readonly<Record<string, unknown>>;

/** As the database keeps it: import_records trims text, and a website is in small letters. Nothing there is null. */
const asKept = (key: string, v: unknown): unknown => {
  if (typeof v !== "string") return v ?? null;
  return (key === "domain" ? v.trim().toLowerCase() : v.trim()) || null;
};
/** As it's compared: Data quality's fixes to a phone number, an email's capitals or the spacing change nothing it says. */
const asRead = (key: string, v: unknown): unknown => {
  const kept = asKept(key, v);
  if (typeof kept !== "string") return kept;
  if (key === "phone") return usPhone(kept) ?? kept;
  return (key === "email" ? kept.toLowerCase() : kept).replace(/\s+/g, " ");
};
/** Whether two values of a property say the same, however each is written. */
export const sameDetail = (key: string, a: unknown, b: unknown): boolean => {
  const [x, y] = [asRead(key, a), asRead(key, b)];
  return x === y || (typeof x === "object" && typeof y === "object" && JSON.stringify(x) === JSON.stringify(y));
};

/** What's remembered of the values a record came with: those an import may change later. */
export const toRemember = (values: Values): Record<string, unknown> => Object.fromEntries(Object.entries(values).filter(([key, v]) => !HELD.has(key) && asKept(key, v) !== null));

/**
 * What to change here, and what to remember HubSpot gave, for a record that may have changed there.
 *
 * - `theirs`: HubSpot's values now, by the property's name here. Emptying one in HubSpot empties nothing here.
 * - `seen`: what HubSpot gave before.
 * - `ours`: what Spector has.
 */
export function updatesFor({ theirs, seen, ours }: { theirs: Values; seen: Values; ours: Values }): { set: Record<string, PropertyValue>; seen: Record<string, unknown> } {
  const set: Record<string, PropertyValue> = {};
  const next: Record<string, unknown> = { ...seen };
  for (const [key, value] of Object.entries(toRemember(theirs))) {
    // One never given before was empty in HubSpot: it fills in one that's empty here, and nothing else.
    const before = Object.hasOwn(seen, key) ? seen[key] : null;
    if (sameDetail(key, value, before)) continue;
    next[key] = value;
    if (!sameDetail(key, value, ours[key]) && sameDetail(key, ours[key], before)) set[key] = value as PropertyValue;
  }
  return { set, seen: next };
}
