import type { TableColumn, TableColumns } from "./columns";
import type { FilterOption, FilterProperty } from "./filters";
import type { Checked, EditableObject, PropertyValue } from "./properties";

/*
 * A firm's own properties, as HubSpot's custom properties: each belongs to one kind of record, and its
 * value lives in the record's `properties` under its key. The database holds every value to its
 * property (20261223000900_custom_properties); these are the same rules for the editor, so a typo is
 * caught before anything is sent. A key reaches SQL only after the database's own key check, here too.
 */

export type CustomPropertyType = "text" | "number" | "money" | "date" | "choice" | "person";

/**
 * One of a choice's options. An archived one is never taken away: the records that hold it keep it and show
 * its label, a filter still finds them, and no value is changed to it until it's restored.
 */
export interface PropertyOption extends FilterOption {
  archived?: boolean;
}

export interface CustomProperty {
  id: string;
  object: EditableObject;
  key: string;
  label: string;
  type: CustomPropertyType;
  /** A choice's options, in the order they're offered, archived ones in their places. */
  options: readonly PropertyOption[];
  group: string;
  description: string | null;
  position: number;
  archived: boolean;
}

export const CUSTOM_PROPERTY_TYPES: readonly { value: CustomPropertyType; label: string }[] = [
  { value: "text", label: "Text" },
  { value: "number", label: "Number" },
  { value: "money", label: "Money" },
  { value: "date", label: "Date" },
  { value: "choice", label: "Choice" },
  { value: "person", label: "Person" },
];

/** The database's own check on a key: nothing that could leave the quoted literal naming it. */
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const PREFIX = "properties.";
const MAX_TEXT = 500;
const MAX_NUMBER = 1e15;
const MAX_MONEY = 1e13;
const DECIMAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const live = (defs: readonly CustomProperty[]) => defs.filter((d) => !d.archived && KEY.test(d.key));

/**
 * The properties a record's About card shows, by key: the firm's layout in its order, less any archived or
 * gone since; with no layout saved, every live property in its group's order.
 */
export function aboutKeys(defs: readonly CustomProperty[], layout: readonly string[] | null): string[] {
  const shown = live(defs);
  if (!layout) return shown.map((d) => d.key);
  const keys = new Set(shown.map((d) => d.key));
  return layout.filter((k) => keys.has(k));
}

/** The most keys a layout holds: its live properties are 100 at most, and archived ones keep their slots past that. */
const MAX_LAYOUT = 1000;

/**
 * The keys a layout is saved as: those chosen, in their order, with each archived property the saved layout
 * holds kept in its slot, so a property restored is back where it was rather than dropped from About. Past
 * 1000 keys, the last archived slots go; About doesn't show them, and nothing chosen is dropped.
 */
export function layoutToSave(saved: readonly string[] | null, chosen: readonly string[], archived: readonly string[]): string[] {
  const gone = new Set(archived);
  const queue = chosen.filter((k) => !gone.has(k));
  const out: string[] = [];
  for (const key of saved ?? []) {
    if (gone.has(key)) out.push(key);
    else if (queue.length) out.push(queue.shift()!);
  }
  const keys = [...out, ...queue];
  for (let i = keys.length - 1; keys.length > MAX_LAYOUT && i >= 0; i--) if (gone.has(keys[i]!)) keys.splice(i, 1);
  return keys;
}

const SECTION: Record<EditableObject, string> = { client: "Client information", person: "Contact information", matter: "Matter information" };

/** Spector's own section of a record's properties, which All properties lists first. */
export const sectionName = (object: EditableObject) => SECTION[object];

/** Why a group can't be named so, or null: Spector's own section of that kind of record is taken. */
export function groupProblem(object: EditableObject, group: string): string | null {
  return group.trim().toLowerCase() === SECTION[object].toLowerCase() ? `${SECTION[object]} is Spector's own section. Name the group something else.` : null;
}

/** A custom property's key, from how the address and the history name it ("properties.tier"); null for anything else. */
export function customKey(property: string): string | null {
  if (!property.startsWith(PREFIX)) return null;
  const key = property.slice(PREFIX.length);
  return KEY.test(key) ? key : null;
}

/** How the address, a column and the history name a custom property. */
export const customName = (key: string) => `${PREFIX}${key}`;

/** An option's value, as the database checks it. */
const OPTION = /^[a-z0-9][a-z0-9_]{0,59}$/;

/** A slug of a label: lower case, accents dropped, anything else an underscore. */
const slug = (label: string) =>
  label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

/**
 * A new property's key, from its label: "Deal value" is deal_value. A kind's keys are unique, archived
 * ones included, so a second Deal value is deal_value_2.
 */
export function propertyKey(label: string, taken: readonly string[]): string {
  let base = slug(label);
  if (!base) base = "property";
  if (!/^[a-z]/.test(base)) base = `p_${base}`;
  base = base.slice(0, 40).replace(/_+$/, "");
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const key = `${base.slice(0, 40 - suffix.length).replace(/_+$/, "")}${suffix}`;
    if (!used.has(key)) return key;
  }
}

export interface OptionInput {
  label: string;
  /** An option the property has already: its value stays, so the records holding it keep it. */
  value?: string;
  /** An option the property has, archived. A new one isn't. */
  archived?: boolean;
}

/**
 * A choice's options as the editor lists them, as the database keeps them: blank rows dropped, labels
 * trimmed, each named once, and a value for each new one made from its label. At least one and at most
 * 100 that people can choose; archived ones past that, 500 in all.
 */
export function propertyOptions(input: readonly OptionInput[]): { ok: true; options: PropertyOption[] } | { ok: false; message: string } {
  const rows = input.map((o) => ({ label: o.label.trim(), value: o.value, archived: Boolean(o.archived && o.value) })).filter((o) => o.label);
  const live = rows.filter((o) => !o.archived).length;
  if (!rows.length) return { ok: false, message: "Add at least one option." };
  if (!live) return { ok: false, message: "Keep at least one option people can choose." };
  if (live > 100) return { ok: false, message: "A choice holds at most 100 options." };
  if (rows.length > 500) return { ok: false, message: "A choice keeps at most 500 options, archived ones included." };
  const seen = new Map<string, { label: string; archived: boolean }>();
  for (const o of rows) {
    if ([...o.label].length > 80) return { ok: false, message: "Keep each option under 80 characters." };
    const first = seen.get(o.label.toLowerCase());
    if (first) {
      const retired = first.archived ? first : o.archived ? o : null;
      return { ok: false, message: retired ? `${retired.label} is archived. Restore it rather than adding it again.` : `${first.label} is listed twice.` };
    }
    seen.set(o.label.toLowerCase(), o);
  }
  // The values options have already are kept first, so a new one never takes them.
  const used = new Set<string>();
  const kept = rows.map((o) => (o.value && OPTION.test(o.value) && !used.has(o.value) ? (used.add(o.value), o.value) : null));
  const options = rows.map((o, i) => {
    let value = kept[i];
    if (!value) {
      const base = slug(o.label).slice(0, 60).replace(/_+$/, "") || "option";
      value = base;
      for (let n = 2; used.has(value); n++) value = `${base.slice(0, 60 - `_${n}`.length).replace(/_+$/, "")}_${n}`;
      used.add(value);
    }
    return o.archived && value === o.value ? { value, label: o.label, archived: true } : { value, label: o.label };
  });
  return { ok: true, options };
}

/** The label of an option the saved ones have and the new ones don't, or null: options are archived, never taken away. */
export function removedOption(saved: readonly PropertyOption[], next: readonly PropertyOption[]): string | null {
  const kept = new Set(next.map((o) => o.value));
  return saved.find((o) => !kept.has(o.value))?.label ?? null;
}

const no = (message: string): Checked => ({ ok: false, message });
const yes = (value: PropertyValue): Checked => ({ ok: true, value });

/** A number as typed: "1,234.5" and " -3 ", but not "1e3". */
function decimal(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const s = value.replace(/[\s,]/g, "");
  return DECIMAL.test(s) ? Number(s) : null;
}

/** What a person typed into a custom property, as the database will keep it, or why it can't be. */
export function checkCustomValue(def: CustomProperty, value: unknown): Checked {
  if (def.archived) return no("Restore this property to change its values.");
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return yes(null);
  switch (def.type) {
    case "text": {
      if (typeof value !== "string") return no("Enter text.");
      const s = value.trim();
      if (/[\r\n\u2028\u2029]/.test(s)) return no("Keep it to one line.");
      return [...s].length <= MAX_TEXT ? yes(s) : no(`Keep it under ${MAX_TEXT} characters.`);
    }
    case "number": {
      const n = decimal(value);
      if (n === null) return no("Enter a number, like 42 or 3.5.");
      return Math.abs(n) < MAX_NUMBER ? yes(n) : no("Enter a smaller number.");
    }
    case "money": {
      const n = decimal(typeof value === "string" ? value.replace(/[\s,]/g, "").replace(/^(-?)\$/, "$1").replace(/^\$-/, "-") : value);
      if (n === null) return no("Enter an amount in dollars, like 1,250.50.");
      if (Math.abs(n) >= MAX_MONEY) return no("Enter a smaller amount.");
      return Math.round(n * 100) / 100 === n ? yes(n) : no("Enter an amount to the cent, like 1,250.50.");
    }
    case "date": {
      const s = typeof value === "string" ? value.trim() : "";
      const real = DAY.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
      return real ? yes(s) : no("Enter a date like 2021-03-15.");
    }
    case "choice": {
      // An archived option stays on the records that hold it, but nothing is changed to it.
      const offered = def.options.filter((o) => !o.archived);
      if (typeof value === "string" && offered.some((o) => o.value === value)) return yes(value);
      const labels = offered.map((o) => o.label);
      if (labels.length > 6 || !labels.length) return no("Choose one of the options.");
      return no(labels.length === 1 ? `Choose ${labels[0]}.` : `Choose ${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}.`);
    }
    case "person":
      return typeof value === "string" && UUID.test(value.trim()) ? yes(value.trim().toLowerCase()) : no("Choose someone in your firm.");
  }
}

/** The SQL that reads a property's value from an index view's `properties`. Only ever a checked key. */
function columnOf(def: CustomProperty): string {
  const k = def.key;
  switch (def.type) {
    case "number":
    case "money":
      return `(case when jsonb_typeof(properties -> '${k}') = 'number' then (properties ->> '${k}')::numeric end)`;
    case "date":
      return `(case when jsonb_typeof(properties -> '${k}') = 'string' then (properties ->> '${k}')::date end)`;
    default:
      return `(properties ->> '${k}')`;
  }
}

const FILTER_TYPE: Record<CustomPropertyType, FilterProperty["type"]> = {
  text: "text",
  number: "decimal",
  money: "decimal",
  date: "date",
  choice: "choice",
  person: "member",
};

/** The live custom properties as More filters offer them, after the built-in ones. An archived one isn't filtered on. */
export function customFilterProperties(defs: readonly CustomProperty[]): FilterProperty[] {
  return live(defs).map((d) => ({
    key: customName(d.key),
    label: d.label,
    type: FILTER_TYPE[d.type],
    column: columnOf(d),
    // An archived option is still found, after the live ones and marked, to find the records that hold it.
    ...(d.type === "choice"
      ? {
          options: [
            ...d.options.filter((o) => !o.archived).map(({ value, label }) => ({ value, label })),
            ...d.options.filter((o) => o.archived).map(({ value, label }) => ({ value, label: `${label} (archived)` })),
          ],
        }
      : {}),
  }));
}

const WIDTH: Record<CustomPropertyType, number> = { text: 200, number: 144, money: 144, date: 128, choice: 168, person: 184 };

/** The live custom properties as Edit columns offers them. A row's value is in its `properties`. */
export function customColumns(defs: readonly CustomProperty[]): TableColumn[] {
  return live(defs).map((d) => ({
    key: customName(d.key),
    label: d.label,
    width: WIDTH[d.type],
    ...(d.type === "number" || d.type === "money" ? { align: "right" as const } : {}),
  }));
}

/** A table's columns with the firm's own after them; what it shows by default doesn't change. */
export function withCustomColumns(table: TableColumns, defs: readonly CustomProperty[]): TableColumns {
  return { ...table, columns: [...table.columns, ...customColumns(defs)] };
}

const MONEY = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 10 });

/**
 * A custom value as a cell, a record or an export shows it; null for none. A day is the caller's to
 * write (it knows the firm's format), and a person who has left the firm is a former member.
 */
export function customValueText(
  def: CustomProperty,
  value: unknown,
  opts: { nameOf?: (id: string) => string | undefined; day?: (day: string) => string } = {},
): string | null {
  if (value === null || value === undefined || value === "") return null;
  switch (def.type) {
    case "money":
      return typeof value === "number" ? MONEY.format(value) : String(value);
    case "number":
      return typeof value === "number" ? NUMBER.format(value) : String(value);
    case "choice":
      return def.options.find((o) => o.value === value)?.label ?? String(value);
    case "person":
      return opts.nameOf?.(String(value)) ?? "Former member";
    case "date":
      return opts.day ? opts.day(String(value)) : String(value);
    case "text":
      return String(value);
  }
}
