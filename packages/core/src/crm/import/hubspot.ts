import { customName, propertyOptions, type CustomProperty, type CustomPropertyType } from "../custom-properties";
import { importFields, readCell, type ImportField, type ImportObject } from "./fields";

/*
 * HubSpot's companies and contacts as Import takes a file: which of its properties can come in, where each one goes
 * (a property the firm has, or a new one with HubSpot's name, type and choices), what starts ticked, and each record's
 * values as cells. Everything here is a suggestion the person can change; the server and the database read and check
 * every cell again.
 */

export type HubspotKind = "companies" | "contacts";
export const HUBSPOT_KINDS: readonly HubspotKind[] = ["companies", "contacts"];

/** A property as HubSpot describes it. */
export interface HubspotProperty {
  name: string;
  label: string;
  /** string, number, date, datetime, enumeration, bool, phone_number. */
  type: string;
  /** How HubSpot shows it: text, textarea, select, radio, checkbox, booleancheckbox… */
  fieldType: string;
  options: readonly { value: string; label: string; hidden: boolean }[];
  /** Made by the firm, not by HubSpot. */
  own: boolean;
  calculated: boolean;
  /** HubSpot fills it in; nobody types it. */
  readOnly: boolean;
  money: boolean;
}

export interface HubspotRecord {
  id: string;
  /** Each property that has a value, by its name. */
  values: Readonly<Record<string, string>>;
}

/** One stage of HubSpot's lifecycle, and how many records are in it. "" is no stage. */
export interface HubspotStage {
  value: string;
  label: string;
  count: number;
}

/** A property Spector would make for a column, as the firm's own. */
export interface NewProperty {
  label: string;
  type: CustomPropertyType;
  /** A choice's labels, in HubSpot's order. */
  options: readonly string[];
}

export type LeftOut = "empty" | "rare" | "calculated" | "bookkeeping" | "no_room" | "no_permission";

/** Something HubSpot has that Import can bring in as one column. */
export interface HubspotColumn {
  /** The column's name in the import: HubSpot's label, told apart from any other of that name. */
  header: string;
  /** The HubSpot properties it's read from. */
  from: readonly string[];
  /** Where it goes if the firm has nothing for it; null when it can only fill a property the firm has. */
  make: NewProperty | null;
  /** The property it goes to by itself, as import_records names it. */
  to: string | null;
  /** More than one choice in HubSpot, which Spector keeps as text. */
  several: boolean;
  own: boolean;
  /** Why it isn't one of the likely ones, whatever it holds. */
  aside: "calculated" | "bookkeeping" | null;
}

/** Where a column goes: a property the firm has, a new one, or nowhere. */
export type ColumnChoice = { to: "property"; key: string } | { to: "new"; make: NewProperty } | { to: "nothing" };

export interface SuggestedColumn {
  column: HubspotColumn;
  choice: ColumnChoice;
  /** Why it starts unticked; null when it's ticked. */
  leftOut: LeftOut | null;
  /** How many of the records looked at have a value, and the first few values. */
  filled: number;
  samples: readonly string[];
}

/** The most properties of each kind a firm has, as the database holds it to. */
export const MAX_PROPERTIES = 100;
const MAX_LABEL = 80;
const MAX_OPTION = 80;
const MAX_OPTIONS = 100;
const MAX_HEADER = 200;
/** "Filled in on at least one record in ten." */
const LIKELY = 0.1;

const STAGE = "lifecyclestage";
/** A contact's company, by HubSpot's id for it: how a person finds their client. */
export const HUBSPOT_COMPANY = "associatedcompanyid";

/** The most new clients in one go: 37 seconds into an empty firm on CI's Postgres. Supabase stops a statement at 2 minutes by default. */
const MOST_CLIENTS = 2_000;
/** The names one go may be compared with: 2,000 new clients in a firm that has 12,000 also took 37 seconds. */
const NAMES_COMPARED = 25_000_000;

/**
 * How many new clients come in at once, for a firm that has this many names on record: each new one's name is compared
 * with all of them, for conflicts. The rest wait for the next go, with the people at them.
 */
export function hubspotClientsAtOnce(names: number): number {
  const fits = NAMES_COMPARED / Math.max(1, names);
  return Math.min(MOST_CLIENTS, Math.max(20, Math.floor(fits / 10) * 10));
}

/** HubSpot properties that are one of Spector's own, whatever they're labelled. */
const KNOWN: Record<ImportObject, Record<string, string>> = {
  client: {
    name: "name",
    domain: "domain",
    phone: "phone",
    industry: "industry",
    email: "email",
    website: "domain",
    [STAGE]: "status",
    hs_lifecyclestage_customer_date: "client_since",
  },
  person: { firstname: "first_name", lastname: "last_name", email: "email", phone: "phone", jobtitle: "title", company: "company" },
};

/** What stands in when a property is empty: a company known only by its website, a person only by their email. */
const INSTEAD: Record<string, readonly string[]> = { name: ["domain"], domain: ["website"], phone: ["mobilephone"], first_name: ["lastname", "email"] };

const STATUS = { lead: "Lead", client: "Client", former: "Former" } as const;
const ADDRESS = ["address", "address2", "city", "state", "zip", "country"];

/** HubSpot's own record-keeping that isn't named hs_…: nobody chose it, and it means nothing outside HubSpot. */
const BOOKKEEPING =
  /^(?:hs_|hubspot|createdate$|lastmodifieddate$|closedate$|notes_|num_|recent_|total_|first_|days_to_|engagements_|ip_|webinareventlastupdated$|currentlyinworkflow$|surveymonkey|owneremail$|ownername$|followercount$|kloutscoregeneral$|linkedinconnections$|twitter|facebook|googleplus|linkedinbio$|associatedcompany|salesforce|is_public$|web_technologies$)/;
/** Types that hold no value a person could read. */
const UNREADABLE = new Set(["json", "object_coordinates"]);

const trimmed = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join("").trimEnd()}…` : s);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const shown = (p: HubspotProperty) => p.options.filter((o) => !o.hidden && o.label.trim());

/** The property Spector would make for one of HubSpot's: its name, its type, and its choices where they fit. */
export function newPropertyFor(p: HubspotProperty): NewProperty {
  const label = trimmed(oneLine(p.label) || p.name, MAX_LABEL);
  const text: NewProperty = { label, type: "text", options: [] };
  if (p.type === "number") return { label, type: p.money ? "money" : "number", options: [] };
  if (p.type === "date" || p.type === "datetime") return { label, type: "date", options: [] };
  if (yesOrNo(p)) return { label, type: "choice", options: ["Yes", "No"] };
  if (p.type !== "enumeration" || severalChoices(p)) return text;
  const options = shown(p).map((o) => oneLine(o.label));
  const made = propertyOptions(options.map((o) => ({ label: o })));
  return made.ok && options.length <= MAX_OPTIONS && options.every((o) => [...o].length <= MAX_OPTION) ? { label, type: "choice", options } : text;
}

const severalChoices = (p: HubspotProperty) => p.type === "enumeration" && p.fieldType === "checkbox";
const yesOrNo = (p: HubspotProperty) => p.type === "bool" || p.fieldType === "booleancheckbox";

/**
 * What HubSpot has of a kind, as columns. A company is a client; a contact is a person, or a client of their own in a
 * firm whose clients are individuals.
 */
export function hubspotColumns(kind: HubspotKind, object: ImportObject, properties: readonly HubspotProperty[]): HubspotColumn[] {
  const byName = new Map(properties.map((p) => [p.name, p]));
  const known = KNOWN[object];
  const used = new Set<string>();
  const taken = new Set<string>();
  const out: HubspotColumn[] = [];
  const add = (label: string, name: string, rest: Omit<HubspotColumn, "header">) => {
    let header = trimmed(oneLine(label) || name, MAX_HEADER);
    if (taken.has(header.toLowerCase())) header = trimmed(`${trimmed(header, 100)} (${name})`, MAX_HEADER);
    if (taken.has(header.toLowerCase())) return;
    taken.add(header.toLowerCase());
    // Two of HubSpot's may share a label; the firm's properties can't, so a new one takes the column's name.
    out.push({ header, ...rest, make: rest.make && { ...rest.make, label: trimmed(header, MAX_LABEL) } });
  };

  if (kind === "contacts" && object === "client") {
    used.add("firstname").add("lastname");
    add("Full name", "fullname", { from: ["firstname", "lastname", "email"], make: null, to: "name", several: false, own: false, aside: null });
    add("Client type", "kind", { from: [], make: null, to: "kind", several: false, own: false, aside: null });
  }
  for (const p of properties) {
    const to = Object.hasOwn(known, p.name) ? known[p.name]! : null;
    if (!to || used.has(p.name) || (p.name === "website" && byName.has("domain"))) continue;
    used.add(p.name);
    const from = [p.name, ...(INSTEAD[to] ?? []).filter((name) => name !== p.name && byName.has(name))];
    if (from.includes("website")) used.add("website");
    add(p.label, p.name, { from, make: null, to, several: false, own: false, aside: null });
  }
  if (object === "client") {
    const parts = ADDRESS.filter((name) => byName.has(name));
    if (parts.length) add("Address", "address", { from: parts, make: null, to: "address", several: false, own: false, aside: null });
    for (const name of parts) used.add(name);
  }
  // Read for its own sake: who the person's client is.
  if (kind === "contacts") used.add(HUBSPOT_COMPANY);
  for (const p of properties) {
    if (used.has(p.name) || UNREADABLE.has(p.type)) continue;
    const aside = p.calculated ? "calculated" : !p.own && (p.readOnly || p.name === STAGE || BOOKKEEPING.test(p.name)) ? "bookkeeping" : null;
    add(p.label, p.name, { from: [p.name], make: newPropertyFor(p), to: null, several: severalChoices(p), own: p.own, aside });
  }
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The day it was in the firm's time zone at a moment HubSpot gives. */
function dayOf(raw: string, timeZone: string): string {
  if (DAY.test(raw)) return raw;
  const at = new Date(/^\d{11,}$/.test(raw) ? Number(raw) : raw);
  if (Number.isNaN(at.getTime())) return raw;
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

/** One HubSpot value as a person would write it: a choice by its label, yes or no, a day. */
function valueText(p: HubspotProperty | undefined, raw: string, timeZone: string): string {
  if (!p) return raw;
  if (yesOrNo(p)) return raw === "true" ? "Yes" : raw === "false" ? "No" : raw;
  if (p.type === "enumeration") {
    const label = (v: string) => oneLine(p.options.find((o) => o.value === v)?.label ?? v);
    return severalChoices(p) ? raw.split(";").filter(Boolean).map(label).join(", ") : label(raw);
  }
  if (p.type === "date" || p.type === "datetime") return dayOf(raw, timeZone);
  // "1.2E7" as 12000000, and an amount to the cent.
  if (p.type === "number" && raw.trim() && Number.isFinite(Number(raw))) return String(p.money ? Math.round(Number(raw) * 100) / 100 : Number(raw));
  return raw;
}

export interface CellReader {
  properties: ReadonlyMap<string, HubspotProperty>;
  timeZone: string;
  /** What each lifecycle stage is in Spector. A stage left out isn't here. */
  stages: Readonly<Record<string, "lead" | "client" | "former">>;
}

/** A record's cell in a column. */
export function hubspotCell(column: HubspotColumn, record: HubspotRecord, r: CellReader): string {
  const said = (name: string) => {
    const raw = record.values[name];
    return raw === undefined ? "" : valueText(r.properties.get(name), raw, r.timeZone).trim();
  };
  if (column.to === "status") {
    const status = r.stages[record.values[STAGE] ?? ""];
    return status ? STATUS[status] : "";
  }
  if (column.to === "kind") return "Person";
  // Someone with only a last name has it as their first, not as both.
  if (column.to === "last_name") return said("firstname") ? said("lastname") : "";
  if (column.to === "name" && column.from[0] === "firstname") return [said("firstname"), said("lastname")].filter(Boolean).join(" ") || said("email");
  if (column.to === "address") {
    // "120 Harbor St, Suite 4, Salem, MA 01970, United States": the state and zip share a comma.
    const part = (name: string) => (column.from.includes(name) ? oneLine(said(name)) : "");
    return [part("address"), part("address2"), part("city"), [part("state"), part("zip")].filter(Boolean).join(" "), part("country")].filter(Boolean).join(", ");
  }
  return column.from.map(said).find(Boolean) ?? "";
}

/** The columns a client or a person can't be made right without: always ticked. */
export const isNeeded = (object: ImportObject, column: HubspotColumn): boolean =>
  object === "client" ? column.to === "name" || column.to === "kind" : column.to === "first_name";

const squash = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The firm's properties with its archived ones usable again, as they are once an import restores them. */
const usable = (defs: readonly CustomProperty[]): CustomProperty[] => defs.map((d) => (d.archived ? { ...d, archived: false } : d));

export interface SuggestFrom {
  columns: readonly HubspotColumn[];
  /** Some of the records, to say what a property holds. */
  looked: readonly HubspotRecord[];
  reader: CellReader;
  /** The firm's properties, archived ones too: one of the same name is offered back rather than made twice. */
  defs: readonly CustomProperty[];
  /** Where this person's last import put each column. */
  remembered: Readonly<Record<string, string>> | null;
  /** False for someone who can't manage the firm's properties. */
  canMake: boolean;
}

/**
 * Where each column starts: Spector's own property for the ones HubSpot also has, where it went last time, the firm's
 * property of the same name, else a new one. Ticked: those the firm made in HubSpot and the ones filled in on a record
 * in ten, unless empty, calculated or HubSpot's own record-keeping.
 */
export function suggestColumns(object: ImportObject, { columns, looked, reader, defs, remembered, canMake }: SuggestFrom): SuggestedColumn[] {
  const own = defs.filter((d) => d.object === object);
  const archived = new Set(own.filter((d) => d.archived).map((d) => customName(d.key)));
  const custom = importFields(object, usable(own)).filter((f) => f.custom);
  const keys = new Set(custom.map((f) => f.key));
  // A live property before an archived one of the same name.
  const byName = new Map([...custom].sort((a, b) => Number(archived.has(b.key)) - Number(archived.has(a.key))).map((f) => [squash(f.label), f.key]));
  const taken = new Set<string>(columns.flatMap((c) => c.to ?? []));
  let room = MAX_PROPERTIES - own.filter((d) => !d.archived).length;
  return columns.map((column): SuggestedColumn => {
    const cells = looked.map((r) => hubspotCell(column, r, reader)).filter(Boolean);
    const seen = { column, filled: cells.length, samples: [...new Set(cells)].slice(0, 3).map((c) => trimmed(oneLine(c), 60)) };
    const last = remembered && Object.hasOwn(remembered, column.header) ? remembered[column.header]! : null;
    const mine = column.to ?? [last, byName.get(squash(column.header)) ?? null].find((k) => k !== null && keys.has(k) && !taken.has(k)) ?? null;
    if (mine) taken.add(mine);
    const choice: ColumnChoice = mine ? { to: "property", key: mine } : column.make ? { to: "new", make: column.make } : { to: "nothing" };
    if (isNeeded(object, column)) return { ...seen, choice, leftOut: null };
    const likely = column.own || (last !== null && last === mine) || cells.length >= looked.length * LIKELY;
    const why: LeftOut | null = cells.length === 0 ? "empty" : (column.aside ?? (likely ? null : "rare"));
    if (why) return { ...seen, choice, leftOut: why };
    // A new property, and an archived one brought back, each take one of the firm's places.
    if (choice.to === "property" && !archived.has(choice.key)) return { ...seen, choice, leftOut: null };
    if (!canMake) return { ...seen, choice, leftOut: "no_permission" };
    if (room <= 0) return { ...seen, choice, leftOut: "no_room" };
    room -= 1;
    return { ...seen, choice, leftOut: null };
  });
}

/** Why the chosen columns can't be checked yet, or null. `others` are names being made in the same import for the same kind of record. */
export function choiceProblem(
  object: ImportObject,
  chosen: readonly { column: HubspotColumn; choice: ColumnChoice }[],
  defs: readonly CustomProperty[],
  others: readonly string[] = [],
): string | null {
  const own = defs.filter((d) => d.object === object);
  const live = own.filter((d) => !d.archived);
  const names = new Set([...live.map((d) => d.label.trim().toLowerCase()), ...others]);
  const back = new Set<string>();
  let made = 0;
  for (const { column, choice } of chosen) {
    if (choice.to === "property") {
      const def = own.find((d) => d.archived && customName(d.key) === choice.key);
      if (def && !back.has(def.key)) {
        back.add(def.key);
        if (names.has(def.label.trim().toLowerCase())) return `There's already a property called ${def.label}. Choose it for “${column.header}” instead of the archived one.`;
        names.add(def.label.trim().toLowerCase());
      }
      continue;
    }
    if (choice.to !== "new") continue;
    made += 1;
    const label = choice.make.label.trim();
    if (!label) return `Name the new property for “${column.header}”.`;
    if ([...label].length > MAX_LABEL) return `Keep the name for “${column.header}” under ${MAX_LABEL} characters.`;
    if (names.has(label.toLowerCase())) return `There's already a property called ${label}. Choose it for “${column.header}”, or name the new one something else.`;
    names.add(label.toLowerCase());
  }
  const room = MAX_PROPERTIES - live.length - others.length;
  if (made + back.size > room) return `A firm keeps up to ${MAX_PROPERTIES} properties of each kind, and there's room for ${Math.max(room, 0)} more. Untick ${made + back.size - Math.max(room, 0)}.`;
  return null;
}

/** What a lifecycle stage starts as: HubSpot's customers are clients, one named as past is a former client, the rest are leads. */
export function stageStatus(stage: Pick<HubspotStage, "value" | "label">): "lead" | "client" | "former" {
  if (/\b(?:former|past|previous|lost|inactive|closed|ex)\b/i.test(stage.label)) return "former";
  return stage.value === "customer" || stage.value === "evangelist" || /\b(?:client|customer)\b/i.test(stage.label) ? "client" : "lead";
}

/** A value that doesn't fit where it's going: left blank, or cut to what the property holds. */
export interface Misfit {
  /** Its record's row. */
  n: number;
  header: string;
  value: string;
  kept: "none" | "cut";
}

export interface HubspotFile {
  headers: string[];
  rows: { n: number; cells: string[] }[];
  /** Each column's property; null for one whose property is still to be made. */
  mapping: Record<string, string | null>;
  make: (NewProperty & { header: string })[];
  /** The keys of the archived properties it fills, to be restored first. */
  restore: string[];
  /** Each row's record in HubSpot, in the rows' order. */
  ids: string[];
  /** Each column's HubSpot property, in the headers' order, to find it again whatever it's labelled by then (columnSource). */
  sources: string[];
  misfits: Misfit[];
}

/** Longest first, so a cut value is as whole as it can be. */
const CUTS = [500, 300, 200, 120, 100, 80, 40];

/** A cell its property can hold: as it is, on one line and cut to length for text, or empty. */
function fit(field: ImportField, cell: string): { cell: string; kept: "all" | Misfit["kept"] } {
  if (!cell || readCell(field, cell, []).ok) return { cell, kept: "all" };
  if (field.type === "text" || field.type === "phone") {
    const flat = oneLine(cell);
    if (readCell(field, flat, []).ok) return { cell: flat, kept: "all" };
    for (const max of CUTS) {
      const cut = trimmed(flat, max);
      if (field.type === "text" && cut !== flat && readCell(field, cut, []).ok) return { cell: cut, kept: "cut" };
    }
  }
  return { cell: "", kept: "none" };
}

/** The chosen columns of the records in the chosen stages, as Import takes a file's. */
export function hubspotFile(
  object: ImportObject,
  chosen: readonly { column: HubspotColumn; choice: ColumnChoice }[],
  records: readonly HubspotRecord[],
  reader: CellReader,
  defs: readonly CustomProperty[],
): HubspotFile {
  const fields = new Map(importFields(object, usable(defs)).map((f) => [f.key, f]));
  const archived = new Set(defs.filter((d) => d.object === object && d.archived).map((d) => customName(d.key)));
  const columns = chosen.flatMap(({ column, choice }): { column: HubspotColumn; field: ImportField; key: string | null; make: NewProperty | null }[] => {
    if (choice.to === "nothing") return [];
    if (choice.to === "property") {
      const field = fields.get(choice.key);
      return field ? [{ column, field, key: choice.key, make: null }] : [];
    }
    return [{ column, field: fieldOf(object, choice.make), key: null, make: choice.make }];
  });
  const misfits: Misfit[] = [];
  const rows = records.map((record, i) => ({
    n: i + 2,
    cells: columns.map(({ column, field }) => {
      const raw = hubspotCell(column, record, reader);
      const { cell, kept } = fit(field, raw);
      if (kept !== "all") misfits.push({ n: i + 2, header: column.header, value: trimmed(oneLine(raw), 120), kept });
      return cell;
    }),
  }));
  return {
    headers: columns.map((c) => c.column.header),
    rows,
    mapping: Object.fromEntries(columns.map((c) => [c.column.header, c.key])),
    make: columns.flatMap((c) => (c.make ? [{ header: c.column.header, ...c.make }] : [])),
    restore: columns.flatMap((c) => (c.key !== null && archived.has(c.key) ? [c.field.custom!.key] : [])),
    ids: records.map((r) => r.id),
    sources: columns.map((c) => columnSource(c.column)),
    misfits,
  };
}

/** The property a column is known by: the first it's read from, which no two columns of a kind share. "" for one read from none. */
export const columnSource = (column: Pick<HubspotColumn, "from">): string => column.from[0] ?? "";

/** A property that isn't made yet, as Import reads cells against one. */
function fieldOf(object: ImportObject, make: NewProperty): ImportField {
  const options = propertyOptions(make.options.map((label) => ({ label })));
  const def: CustomProperty = {
    id: "new",
    object,
    key: "new",
    label: make.label,
    type: make.type,
    options: make.type === "choice" && options.ok ? options.options : [],
    group: "",
    description: null,
    position: 0,
    archived: false,
  };
  return importFields(object, [def]).at(-1)!;
}
