import { checkCustomValue, customName, sectionName, type CustomProperty } from "../custom-properties";
import { CLIENT_PROPERTIES } from "../filters";
import { checkProperty, type PropertyValue } from "../properties";
import type { ImportFile } from "./read";

/*
 * What a file's columns can be imported as, the first guess at which is which, and each cell read as its
 * property's type before anything is sent: the app names the column a refused row is about, and the database
 * checks every value again as it saves, so this reading is a convenience, never the guard.
 */

export type ImportObject = "client" | "person";

export interface ImportOption {
  value: string;
  label: string;
  /** Other words a file may use for it ("Company" for Organization). */
  names?: readonly string[];
}

/** A property a column can be imported as. */
export interface ImportField {
  /** As import_records takes it: Spector's own name, or properties.<key>. */
  key: string;
  /** The kind of record it's a property of, which checks its values. */
  object: ImportObject;
  label: string;
  type: "text" | "email" | "phone" | "website" | "date" | "number" | "money" | "choice" | "person";
  /** Where the Map step lists it: Spector's own section, or the firm's group. */
  group: string;
  options?: readonly ImportOption[];
  /** Other headers a file may give it, besides its name and key. */
  names?: readonly string[];
  /** The firm's own property, which checks its values. */
  custom?: CustomProperty;
}

/** Someone at the firm, whom a cell names by their name or email. */
export interface ImportMember {
  id: string;
  name: string;
  email?: string | null;
}

export type ReadCell = { ok: true; value: PropertyValue } | { ok: false; message: string };

/** One row as import_records takes it: its read values, or the cell it couldn't read; its cells either way. */
export type FileRow = { n: number; values: Record<string, PropertyValue>; cells: string[] } | { n: number; refused: { column: string; detail: string }; cells: string[] };

const optionsOf = (key: string) => CLIENT_PROPERTIES.find((p) => p.key === key)!.options!;
const STATUS_NAMES: Record<string, readonly string[]> = {
  lead: ["prospect", "potential client"],
  client: ["current client", "active client", "active", "customer"],
  former: ["former client", "past client", "inactive"],
};
const KIND_NAMES: Record<string, readonly string[]> = {
  person: ["person", "consumer"],
  organization: ["organisation", "company", "business", "entity", "org"],
};
const withNames = (key: string, names: Record<string, readonly string[]>): ImportOption[] =>
  optionsOf(key).map((o) => ({ value: o.value, label: o.label, names: names[o.value] ?? [] }));

const EMAIL_NAMES = ["e-mail", "email address", "e-mail address", "mail"];
const PHONE_NAMES = ["phone number", "telephone", "tel", "mobile", "mobile phone", "cell", "work phone", "office phone"];

const CLIENT_FIELDS: Omit<ImportField, "group" | "object">[] = [
  { key: "name", label: "Name", type: "text", names: ["company", "company name", "client", "client name", "organization", "organisation", "account", "account name", "business name"] },
  { key: "kind", label: "Client type", type: "choice", options: withNames("kind", KIND_NAMES), names: ["type", "kind", "client kind"] },
  { key: "status", label: "Status", type: "choice", options: withNames("status", STATUS_NAMES), names: ["client status", "lifecycle stage", "stage"] },
  { key: "email", label: "Email", type: "email", names: EMAIL_NAMES },
  { key: "phone", label: "Phone", type: "phone", names: PHONE_NAMES },
  { key: "domain", label: "Website", type: "website", names: ["website url", "web site", "url", "domain", "company domain name", "web"] },
  { key: "industry", label: "Industry", type: "text", names: ["sector"] },
  { key: "address", label: "Address", type: "text", names: ["street address", "mailing address", "billing address"] },
  { key: "source", label: "Source", type: "text", names: ["lead source", "referral source", "original source", "referred by"] },
  { key: "practice_area", label: "Practice area", type: "text", names: ["practice", "area of law"] },
  { key: "client_since", label: "Client since", type: "date", names: ["since", "customer since", "client since date"] },
  {
    key: "responsible_id",
    label: "Responsible attorney",
    type: "person",
    names: ["responsible", "responsible lawyer", "attorney", "lead attorney", "owner", "client owner", "company owner", "contact owner"],
  },
  { key: "originating_id", label: "Originating attorney", type: "person", names: ["originating", "originator", "originating lawyer", "origination"] },
];

const PERSON_FIELDS: Omit<ImportField, "group" | "object">[] = [
  { key: "first_name", label: "First name", type: "text", names: ["first", "firstname", "given name", "forename"] },
  { key: "last_name", label: "Last name", type: "text", names: ["last", "lastname", "surname", "family name"] },
  { key: "full_name", label: "Full name", type: "text", names: ["name", "contact name", "contact", "person"] },
  { key: "email", label: "Email", type: "email", names: EMAIL_NAMES },
  { key: "phone", label: "Phone", type: "phone", names: PHONE_NAMES },
  { key: "title", label: "Job title", type: "text", names: ["title", "position", "role", "job"] },
  { key: "company", label: "Company", type: "text", names: ["company name", "organization", "organisation", "employer"] },
  { key: "client", label: "Client", type: "text", names: ["client name", "account", "account name"] },
];

const CUSTOM_TYPE: Record<CustomProperty["type"], ImportField["type"]> = {
  text: "text",
  number: "number",
  money: "money",
  date: "date",
  choice: "choice",
  person: "person",
};

/** What a client's or a person's columns can be imported as: Spector's own properties, then the firm's live ones. */
export function importFields(object: ImportObject, defs: readonly CustomProperty[]): ImportField[] {
  const own = (object === "client" ? CLIENT_FIELDS : PERSON_FIELDS).map((f): ImportField => ({ ...f, object, group: sectionName(object) }));
  const custom = defs
    .filter((d) => d.object === object && !d.archived)
    .map(
      (d): ImportField => ({
        key: customName(d.key),
        object,
        label: d.label,
        type: CUSTOM_TYPE[d.type],
        group: d.group,
        ...(d.type === "choice" ? { options: d.options.filter((o) => !o.archived).map((o) => ({ value: o.value, label: o.label })) } : {}),
        custom: d,
      }),
    );
  return [...own, ...custom];
}

/** Text as a header or a choice is compared: no accents, case or punctuation. */
function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
const squash = (text: string) => fold(text).replace(/ /g, "");

/**
 * Each header's property, or null for Don't import. The person's last import wins for the headers it had; then a
 * header that is a property's name or key; then one of a property's common names. Each property is taken once.
 */
export function guessMapping(headers: readonly string[], fields: readonly ImportField[], remembered: Readonly<Record<string, string | null>> | null): Record<string, string | null> {
  const out: Record<string, string | null> = Object.fromEntries(headers.map((h) => [h, null]));
  const taken = new Set<string>();
  const byKey = new Map(fields.map((f) => [f.key, f]));
  for (const header of headers) {
    const key = remembered && Object.hasOwn(remembered, header) ? remembered[header] : undefined;
    if (key && byKey.has(key) && !taken.has(key)) {
      out[header] = key;
      taken.add(key);
    }
  }
  const passes: ((f: ImportField) => string[])[] = [(f) => [f.label, f.key, f.key.replace(/^properties\./, "")], (f) => [...(f.names ?? [])]];
  for (const names of passes) {
    for (const header of headers) {
      if (out[header] !== null) continue;
      const h = squash(header);
      if (!h) continue;
      const hit = fields.find((f) => !taken.has(f.key) && names(f).some((n) => squash(n) === h));
      if (hit) {
        out[header] = hit.key;
        taken.add(hit.key);
      }
    }
  }
  return out;
}

/** What the mapping still needs before the file can be read, or null. */
export function mappingProblem(object: ImportObject, mapping: Readonly<Record<string, string | null>>): string | null {
  const chosen = new Set(Object.values(mapping).filter((k): k is string => k !== null));
  if (object === "client") return chosen.has("name") ? null : "Choose the column that holds each client's name.";
  if (chosen.has("full_name") && (chosen.has("first_name") || chosen.has("last_name"))) return "Import either Full name, or First name and Last name.";
  return chosen.has("first_name") || chosen.has("full_name") ? null : "Choose the column that holds each person's first name, or their full name.";
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAY_MS = 86_400_000;
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
const BAD_DATE = "Enter a date like 2026-12-05 or 12/5/2026.";

const month = (name: string) => {
  const n = name.toLowerCase().replace(/\.$/, "");
  return n.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(n) || (n === "sept" && m === "september")) + 1 : 0;
};
/** A two-digit year as Excel reads it: 00 to 29 in this century, 30 to 99 in the last. */
const year = (text: string) => (text.length === 2 ? (Number(text) < 30 ? 2000 : 1900) + Number(text) : Number(text));

/** A day ("2026-12-05") from how a spreadsheet or a person writes one, or null. Slashes read month first, as in the US. */
export function readDate(raw: string): string | null {
  const s = raw.trim();
  let y = 0;
  let m = 0;
  let d = 0;
  let hit: RegExpExecArray | null;
  if ((hit = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(s))) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(s))) [m, d, y] = [Number(hit[1]), Number(hit[2]), year(hit[3]!)];
  else if ((hit = /^([a-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}|\d{2})$/i.exec(s))) [m, d, y] = [month(hit[1]!), Number(hit[2]), year(hit[3]!)];
  else if ((hit = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]([a-z]{3,9}\.?),?[\s-](\d{4}|\d{2})$/i.exec(s))) [d, m, y] = [Number(hit[1]), month(hit[2]!), year(hit[3]!)];
  else if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    // An Excel date that reached the file as its serial number.
    return new Date(EXCEL_EPOCH + Math.floor(Number(s)) * DAY_MS).toISOString().slice(0, 10);
  } else return null;
  if (!m || !d || y < 1000) return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
}

/** An amount as checkCustomValue reads one: an accountant's (parentheses) as a minus, and no "USD". */
function amount(raw: string): string {
  let s = raw.trim();
  const negative = /^\(.*\)$/.test(s);
  if (negative) s = s.slice(1, -1).trim();
  s = s.replace(/^(?:usd|us\$)\s*/i, "").replace(/\s*usd$/i, "");
  return negative ? `-${s}` : s;
}

function choose(options: readonly ImportOption[], raw: string): string | null {
  const said = fold(raw);
  return options.find((o) => [o.label, o.value, ...(o.names ?? [])].some((n) => fold(n) === said))?.value ?? null;
}

function member(members: readonly ImportMember[], raw: string): ReadCell {
  const said = raw.trim();
  const byEmail = members.filter((m) => m.email && m.email.trim().toLowerCase() === said.toLowerCase());
  const found = byEmail.length ? byEmail : members.filter((m) => m.id === said.toLowerCase() || fold(m.name) === fold(said));
  if (found.length === 1) return { ok: true, value: found[0]!.id };
  return found.length
    ? { ok: false, message: `${found.length} people at the firm are named ${said}. Use their email instead.` }
    : { ok: false, message: `No one at the firm is named ${said}. Use their name or email as Spector has it.` };
}

const CHOICE_ERROR = (options: readonly ImportOption[]) => {
  const labels = options.map((o) => o.label);
  if (!labels.length || labels.length > 6) return "Choose one of the options.";
  return labels.length === 1 ? `Choose ${labels[0]}.` : `Choose ${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}.`;
};

/** A cell as its property's value, null for an empty cell (which sets nothing), or why it can't be read. */
export function readCell(field: ImportField, raw: string, members: readonly ImportMember[]): ReadCell {
  if (!raw.trim()) return { ok: true, value: null };
  const def = field.custom;
  const check = (value: unknown): ReadCell => {
    if (def) return checkCustomValue(def, value);
    // A person's client and full name, and a client's type, aren't edited one at a time; the rest are.
    if (field.key === "client") return typeof value === "string" && value.trim().length > 200 ? { ok: false, message: "Keep the client's name under 200 characters." } : { ok: true, value: (value as string).trim() };
    if (field.key === "full_name") return { ok: true, value: (value as string).trim().replace(/\s+/g, " ") };
    if (field.key === "kind") return { ok: true, value: value as string };
    return checkProperty(field.object, field.key, value);
  };
  switch (field.type) {
    case "date": {
      const day = readDate(raw);
      return day ? check(day) : { ok: false, message: BAD_DATE };
    }
    case "money":
      return check(amount(raw));
    case "choice": {
      const value = choose(field.options ?? [], raw);
      if (value !== null) return check(value);
      return def ? check(raw.trim()) : { ok: false, message: CHOICE_ERROR(field.options ?? []) };
    }
    case "person": {
      const found = member(members, raw);
      return found.ok ? check(found.value) : found;
    }
    default:
      return check(raw);
  }
}

/** "Marsh, Lena" and "Lena Marsh" as Lena and Marsh; "Mary Ann Smith" as Mary Ann and Smith; "Cher" as Cher. */
function splitName(full: string): { first_name: string; last_name?: string } {
  const comma = full.indexOf(",");
  if (comma > 0) {
    const last = full.slice(0, comma).trim();
    const first = full.slice(comma + 1).trim();
    return first ? { first_name: first, ...(last ? { last_name: last } : {}) } : { first_name: last };
  }
  const space = full.lastIndexOf(" ");
  return space > 0 ? { first_name: full.slice(0, space), last_name: full.slice(space + 1) } : { first_name: full };
}

/** The file's rows as import_records takes them, each cell read as its column's property. */
export function buildRows(file: ImportFile, mapping: Readonly<Record<string, string | null>>, fields: readonly ImportField[], members: readonly ImportMember[]): FileRow[] {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const columns = file.headers.flatMap((header, i) => {
    const key = mapping[header];
    const field = key ? byKey.get(key) : undefined;
    return field ? [{ header, i, field }] : [];
  });
  return file.rows.map((row): FileRow => {
    const values: Record<string, PropertyValue> = {};
    for (const { header, i, field } of columns) {
      const read = readCell(field, row.cells[i] ?? "", members);
      if (!read.ok) return { n: row.n, refused: { column: header, detail: read.message }, cells: row.cells };
      if (read.value === null) continue;
      if (field.key === "full_name") {
        const name = splitName(read.value as string);
        for (const [k, v] of Object.entries(name)) {
          const checked = checkProperty("person", k, v);
          if (!checked.ok) return { n: row.n, refused: { column: header, detail: checked.message }, cells: row.cells };
          values[k] = checked.value;
        }
      } else values[field.key] = read.value;
    }
    return { n: row.n, values, cells: row.cells };
  });
}
