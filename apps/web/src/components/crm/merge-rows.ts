import type { CustomProperty, PropertyValue } from "@spector/core";
import type { MergeEffect, MergeStop } from "@/server/crm/merge";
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

/** Why two records aren't merged, and the other's name where keeping that one would do. Of a matter the person can't open, only that there is one. */
export function stopText(object: MergeObject, stop: MergeStop, gone: string | null = null, instead: string | null = null): string {
  const why: Record<MergeStop, string> = {
    restricted: `Part of ${gone ?? "the other record"} is on a matter you can't open. Someone who can open that matter may be able to merge them.`,
    apart: `Part of one of these ${object === "client" ? "clients" : "records"} is on a matter you can't open, so these two stay apart.`,
    walled:
      object === "client"
        ? "Some people at the firm are kept out of one of these clients. Merged, its notes, events and messages would open to them, so these two stay apart."
        : "Some people at the firm are kept out of one of these records. Merged, its notes and contact details would open to them, so these two stay apart.",
  };
  return why[stop] + (instead ? ` You can merge them if you keep ${instead} instead.` : "");
}

/** Whether what a merge comes to is that it's refused. */
export const isStop = (opens: MergeEffect["opens"] | undefined): opens is MergeStop => opens === "restricted" || opens === "apart" || opens === "walled";

/** What each side's rates come to: shown when either client has rates of its own. */
export const RATES_TEXT =
  "Where both clients have a rate for someone, each matter keeps its own. Where only one does, that rate applies to every matter without one of its own. Time already logged doesn't change.";

const LIST = new Intl.ListFormat("en");
/** "Dana Okafor, Sam Reyes, Priya Natarajan and 9 others". */
const listed = (items: readonly string[], most = 4) =>
  LIST.format(items.length > most ? [...items.slice(0, most - 1), `${items.length - most + 1} others`] : items);

/** What the merge changes for people, said before anyone merges: who sees more, who can't open it any more, and who's in the portal. */
export function effectsText(object: MergeObject, keptName: string, { opens, shared, closes, portal }: MergeEffect): string[] {
  const said: string[] = [];
  if (opens === "team") {
    said.push(
      object === "client"
        ? "Some people at the firm can open only one of these clients. Once merged, they'll see everything on either that isn't on a matter: notes, tasks, events, documents, messages, email and agreements."
        : "Some people at the firm can open only one of these records. Once merged, they'll see the notes, tasks and contact details of both.",
    );
  }
  if (shared > 0) said.push(`${keptName} is shared with ${shared === 1 ? "one person" : `${shared} people`}, who will be able to open the matters that move.`);
  if (closes.length) {
    const names = listed(closes.map((c) => c.name));
    const working = closes.filter((c) => c.work > 0);
    said.push(
      [
        // Someone may be on a matter the person merging can't open, which isn't said.
        `${names} won't be able to open the merged ${object === "client" ? "client" : "record"}, or what they have on it, unless they're on one of its matters.`,
        working.length ? `That takes open tasks, promises, deadlines or events out of their lists: ${listed(working.map((c) => `${c.work} for ${c.name}`))}.` : "",
        working.length ? `Reassign that work first, or add ${closes.length === 1 ? "them" : "these people"} to one of its matters.` : "",
      ]
        .filter(Boolean)
        .join(" "),
      object === "client"
        ? "On matters of their own, this client and its people won't be named as parties any more, and calls, tasks and chats about them go out of sight."
        : "On matters of their own, this person won't be named as a party any more, and calls and tasks about them go out of sight.",
    );
  }
  if (portal.sees.length === 1) said.push(`${portal.sees[0]} signs in to the client portal for one of these clients, and will see what the firm has shared with either.`);
  if (portal.sees.length > 1) said.push(`${listed(portal.sees)} sign in to the client portal for these clients. Each will see what the firm has shared with either.`);
  if (portal.loses.length) {
    said.push(
      `${listed(portal.loses)} won't see anything in the client portal any more, unless whoever made their link is on one of the merged client's matters. Make ${portal.loses.length === 1 ? "them" : "each of them"} a new link after the merge.`,
    );
  }
  return said;
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Said when nothing listed below is on the other record: what else it has still moves. */
export const nothingText = (object: MergeObject, name: string) =>
  object === "client" ? `${name} has no matters, people, history, tasks, documents or billing to move.` : `${name} has no roles on matters, history or tasks to move.`;

/** "1 matter, 2 people and 3 tasks", from what's on the other record, or what a merge moved. */
export function movesText(object: MergeObject, counts: Record<string, number>): string | null {
  const words: [string, string, string][] =
    object === "client"
      ? [
          ["matters", "matter", "matters"],
          ["people", "person", "people"],
          ["activities", "note, call or meeting", "notes, calls and meetings"],
          ["events", "calendar event", "calendar events"],
          ["tasks", "task", "tasks"],
          ["documents", "document", "documents"],
          ["emails", "email thread", "email threads"],
          ["agreements", "agreement", "agreements"],
          ["inquiries", "inquiry", "inquiries"],
          ["updates", "client update", "client updates"],
          ["promises", "promise", "promises"],
          ["invoices", "invoice", "invoices"],
          ["time", "time entry", "time entries"],
          ["expenses", "expense", "expenses"],
        ]
      : [
          ["parties", "role as a party on a matter", "roles as a party on matters"],
          ["activities", "note, call or meeting", "notes, calls and meetings"],
          ["tasks", "task", "tasks"],
        ];
  // Meetings held in Spector are counted beside the ones people logged.
  const all: Record<string, number> = { ...counts, activities: (counts.activities ?? 0) + (counts.meetings ?? 0) };
  const parts = words.flatMap(([key, one, many]) => (all[key] ? [counted(all[key], one, many)] : []));
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
