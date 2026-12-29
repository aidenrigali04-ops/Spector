import {
  choiceProblem,
  HUBSPOT_COMPANY,
  hubspotColumns,
  hubspotFile,
  IMPORT_LIMITS,
  isNeeded,
  stageStatus,
  suggestColumns,
  type CellReader,
  type ColumnChoice,
  type HubspotKind,
  type HubspotRecord,
  type ImportObject,
  type Misfit,
  type SuggestedColumn,
} from "@spector/core";
import type { HubspotImportPart, HubspotResult } from "@/server/crm/hubspot-import";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";

/*
 * What a person has chosen to bring in from HubSpot, over what Spector suggests: the page draws it, and the check and
 * the import are made from it. Nothing here asks the server anything.
 */

export type StageChoice = "lead" | "client" | "former" | "out";
export interface ColumnEdit {
  on?: boolean;
  choice?: ColumnChoice;
}

/** What the person changed for a kind; everything else is as suggested. */
export interface KindPlan {
  on: boolean;
  /** A contact is a person, or a client of their own in a firm whose clients are individuals. */
  object: ImportObject;
  stages: Readonly<Record<string, StageChoice>>;
  edits: Readonly<Record<string, ColumnEdit>>;
}
export type Plan = Record<HubspotKind, KindPlan>;

export interface PlanRow {
  suggested: SuggestedColumn;
  needed: boolean;
  on: boolean;
  choice: ColumnChoice;
}

export interface KindView {
  kind: HubspotKind;
  object: ImportObject;
  on: boolean;
  rows: PlanRow[];
  /** How many records are in the stages chosen. */
  count: number;
  /** What to fix before it can be checked, or null. */
  problem: string | null;
}

export function startPlan({ looks }: HubspotSetup): Plan {
  const stages = (kind: HubspotKind) => Object.fromEntries(looks[kind].stages.map((s) => [s.value, stageStatus(s)]));
  return {
    companies: { on: looks.companies.total > 0, object: "client", stages: stages("companies"), edits: {} },
    contacts: { on: looks.contacts.total > 0, object: "person", stages: stages("contacts"), edits: {} },
  };
}

function readerOf(setup: HubspotSetup, kind: HubspotKind, plan: KindPlan): CellReader {
  return {
    properties: new Map(setup.looks[kind].properties.map((p) => [p.name, p])),
    timeZone: setup.timeZone,
    stages: Object.fromEntries(Object.entries(plan.stages).filter((e): e is [string, Exclude<StageChoice, "out">] => e[1] !== "out")),
  };
}

const newLabels = (rows: readonly PlanRow[]) => rows.flatMap((r) => (r.on && r.choice.to === "new" ? [r.choice.make.label.trim().toLowerCase()] : []));

function viewOf(setup: HubspotSetup, kind: HubspotKind, plan: KindPlan, others: readonly string[]): KindView {
  const look = setup.looks[kind];
  const defs = setup.defs[plan.object];
  const suggested = suggestColumns(plan.object, {
    columns: hubspotColumns(kind, plan.object, look.properties),
    looked: look.looked,
    reader: readerOf(setup, kind, plan),
    defs,
    remembered: setup.remembered[kind],
    canMake: setup.canMake,
  });
  const rows = suggested.map((s): PlanRow => {
    const edit = plan.edits[s.column.header] ?? {};
    const needed = isNeeded(plan.object, s.column);
    let choice = edit.choice ?? s.choice;
    // Companies and contacts both becoming clients share the firm's properties: a name is one or the other's.
    if (!edit.choice && choice.to === "new" && others.includes(choice.make.label.trim().toLowerCase())) {
      choice = { to: "new", make: { ...choice.make, label: `${choice.make.label.slice(0, 70)} (contact)` } };
    }
    return { suggested: s, needed, choice, on: needed || ((edit.on ?? s.leftOut === null) && choice.to !== "nothing") };
  });
  const count = look.stages.reduce((n, s) => n + (plan.stages[s.value] === "out" ? 0 : s.count), 0);
  const chosen = rows.filter((r) => r.on).map((r) => ({ column: r.suggested.column, choice: r.choice }));
  const what = kind === "companies" ? "companies" : "contacts";
  const problem = !plan.on
    ? null
    : // Known by their ids, they can come in one go after another, and a contact still finds its company.
      count > IMPORT_LIMITS.rows && !setup.account
      ? `That's ${count.toLocaleString("en-US")} ${what}, and ${IMPORT_LIMITS.rows.toLocaleString("en-US")} come in at a time. Leave out a stage, then bring the rest in after.`
      : choiceProblem(plan.object, chosen, defs, others);
  return { kind, object: plan.object, on: plan.on && count > 0, rows, count, problem };
}

/** The page as it stands: each kind's columns, where they go, and how many records come in. */
export function viewPlan(setup: HubspotSetup, plan: Plan): Record<HubspotKind, KindView> {
  const companies = viewOf(setup, "companies", plan.companies, []);
  const contacts = viewOf(setup, "contacts", plan.contacts, plan.contacts.object === "client" && companies.on ? newLabels(companies.rows) : []);
  return { companies, contacts };
}

/** What a change to one row does: a property fills from one column, so choosing it here takes it from the one that had it. */
export function chooseFor(view: KindView, plan: KindPlan, header: string, choice: ColumnChoice): KindPlan {
  const edits: Record<string, ColumnEdit> = { ...plan.edits, [header]: { on: true, choice } };
  if (choice.to === "property") {
    for (const r of view.rows) {
      const other = r.suggested.column.header;
      if (other === header || r.needed || r.choice.to !== "property" || r.choice.key !== choice.key) continue;
      edits[other] = { on: false, choice: r.suggested.column.make ? { to: "new", make: r.suggested.column.make } : { to: "nothing" } };
    }
  }
  return { ...plan, edits };
}

/** The HubSpot properties to read for a kind: the chosen columns', the stage, and a contact's company. */
export function propertiesToRead(view: KindView): string[] {
  return [...new Set([...view.rows.filter((r) => r.on).flatMap((r) => r.suggested.column.from), "lifecyclestage", ...(view.kind === "contacts" ? [HUBSPOT_COMPANY] : [])])];
}

export interface ReadyPart {
  part: HubspotImportPart;
  /** Each row's name, to say who a note is about. */
  names: ReadonlyMap<number, string>;
  misfits: readonly Misfit[];
}

/** The records in the chosen stages as the import takes them; null when there are none. */
export function readyPart(setup: HubspotSetup, plan: KindPlan, view: KindView, records: readonly HubspotRecord[]): ReadyPart | null {
  const wanted = records.filter((r) => plan.stages[r.values.lifecyclestage ?? ""] !== "out");
  if (!view.on || !wanted.length) return null;
  const reader = readerOf(setup, view.kind, plan);
  const { misfits, headers, rows, mapping, make, restore, ids, sources } = hubspotFile(
    view.object,
    view.rows.filter((r) => r.on).map((r) => ({ column: r.suggested.column, choice: r.choice })),
    wanted,
    reader,
    setup.defs[view.object],
  );
  const naming = headers.flatMap((h, i) => (["name", "first_name", "last_name"].includes(mapping[h] ?? "") ? [i] : []));
  return {
    part: {
      from: view.kind,
      object: view.object,
      headers,
      rows,
      mapping,
      make: make.map((m) => ({ header: m.header, label: m.label, type: m.type === "person" ? "text" : m.type, options: [...m.options] })),
      restore,
      ids,
      companies: view.object === "person" ? wanted.map((r) => r.values[HUBSPOT_COMPANY] ?? null) : null,
      sources,
      stages: { ...reader.stages },
    },
    names: new Map(rows.map((r) => [r.n, naming.map((i) => r.cells[i]).filter(Boolean).join(" ") || "No name"])),
    misfits,
  };
}

/** Only these rows of each part, without the parts that have none. */
const only = (ready: readonly ReadyPart[], keeps: (part: HubspotImportPart) => ReadonlySet<number>): ReadyPart[] =>
  ready.flatMap((r) => {
    const keep = keeps(r.part);
    if (!keep.size) return [];
    const part = without(r.part, new Set(r.part.rows.flatMap((row) => (keep.has(row.n) ? [] : [row.n]))));
    return [{ part, names: r.names, misfits: r.misfits.filter((m) => keep.has(m.n)) }];
  });

/** What one go is sent of what's left: as many of each as an import takes, and no contact before its company. */
export function nextGo(left: readonly ReadyPart[], most: number = IMPORT_LIMITS.rows): ReadyPart[] {
  const later = new Set(left.find((r) => r.part.from === "companies")?.part.ids.slice(most));
  return only(left, (part) => new Set(part.rows.filter((_, i) => !later.has(part.companies?.[i] ?? "")).slice(0, most).map((r) => r.n)));
}

/** What's left after a go: what it wasn't sent, and what it says waits. */
export function leftAfter(left: readonly ReadyPart[], sent: readonly ReadyPart[], result: HubspotResult): ReadyPart[] {
  const over = new Map(sent.map((r, i) => {
    const waits = new Set(result.parts[i]!.waiting);
    return [r.part.from, new Set(r.part.rows.flatMap((row) => (waits.has(row.n) ? [] : [row.n])))];
  }));
  return only(left, (part) => new Set(part.rows.flatMap((r) => (over.get(part.from)?.has(r.n) ? [] : [r.n]))));
}

export const rowsIn = (ready: readonly ReadyPart[]) => ready.reduce((n, r) => n + r.part.rows.length, 0);

/** The part without these rows. */
export function without(part: HubspotImportPart, rows: ReadonlySet<number>): HubspotImportPart {
  const keep = part.rows.map((r) => !rows.has(r.n));
  const kept = <T,>(all: readonly T[]) => all.filter((_, i) => keep[i]);
  return { ...part, rows: kept(part.rows), ids: kept(part.ids), companies: part.companies && kept(part.companies) };
}
