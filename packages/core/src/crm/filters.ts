import { customKey } from "./custom-properties";
import { CONFLICTS_STATUSES, ENGAGEMENT_STATUSES, FEE_TERMS } from "./pipeline";
import { fold } from "./search";
import { startOfDayBefore, zonedTime } from "./time";

/*
 * Filters on any property of an index, in HubSpot's shape: the More chips beside the quick filters,
 * each one AND-ed, and Advanced filters' groups, joined by OR, each group's conditions joined by AND.
 * The address carries them as compact JSON (`more` and `adv`), read forgivingly: anything unknown,
 * malformed or hostile is dropped, never an error. Linked records are arrays the index views hold, so
 * every condition is one SQL condition over the view, its values bound as parameters.
 */

/** number: a count, compared as a whole number. decimal: a firm's own number or amount, compared as it is. */
export type PropertyType = "text" | "choice" | "member" | "number" | "decimal" | "date" | "datetime" | "boolean" | "tags" | "matter" | "segment";

export type Op =
  | "contains"
  | "not_contains"
  | "is"
  | "is_not"
  | "known"
  | "unknown"
  | "any"
  | "none"
  | "eq"
  | "gt"
  | "lt"
  | "on"
  | "before"
  | "after"
  | "last_days"
  | "over_days"
  | "all"
  | "has"
  | "has_none"
  | "in"
  | "not_in";

export interface FilterOption {
  value: string;
  label: string;
}

export interface FilterProperty {
  key: string;
  label: string;
  type: PropertyType;
  /** The index view's column, when it isn't the key. */
  column?: string;
  /** A choice's or a tag's values. A choice without them takes the firm's own (its practice areas). */
  options?: readonly FilterOption[];
  /** A yes or no that's yes when any of these counts is above zero, as Needs attention is. */
  anyOf?: readonly string[];
}

/** "Has an open Litigation matter": statuses, practice areas, both, or neither (any matter at all). */
export interface MatterFact {
  status: string[];
  practice: string[];
}

export interface Condition {
  property: string;
  op: Op;
  value?: unknown;
}

export interface Segment {
  id: string;
  kind: "fixed" | "filter";
  /** A segment from filters keeps them as an address keeps them: `more` and `adv`. */
  params: string | null;
}

export interface FilterContext {
  now: Date;
  timeZone: string;
  /** The asker's id: "Me" in a member filter. */
  me: string;
  /** The firm's live segments of the index's kind. */
  segments: ReadonlyMap<string, Segment>;
  /** Set while a segment from filters is read as its own filters: one from filters inside it can't be read. */
  inSegment?: boolean;
}

export const OPS_BY_TYPE: Record<PropertyType, readonly Op[]> = {
  text: ["contains", "not_contains", "is", "is_not", "known", "unknown"],
  choice: ["any", "none", "known", "unknown"],
  member: ["any", "none", "known", "unknown"],
  number: ["eq", "gt", "lt"],
  decimal: ["eq", "gt", "lt", "known", "unknown"],
  date: ["on", "before", "after", "last_days", "over_days", "known", "unknown"],
  datetime: ["on", "before", "after", "last_days", "over_days", "known", "unknown"],
  boolean: ["is"],
  tags: ["any", "all", "none", "known", "unknown"],
  matter: ["has", "has_none"],
  segment: ["in", "not_in"],
};

const CLIENT_STATUS_OPTIONS: readonly FilterOption[] = [
  { value: "lead", label: "Lead" },
  { value: "client", label: "Client" },
  { value: "former", label: "Former" },
];
export const MATTER_STATUS_OPTIONS: readonly FilterOption[] = [
  { value: "intake", label: "Intake" },
  { value: "open", label: "Open" },
  { value: "closed", label: "Closed" },
];
const CONTACT_ROLE_OPTIONS: readonly FilterOption[] = [
  { value: "primary_contact", label: "Primary contact" },
  { value: "billing_contact", label: "Billing contact" },
  { value: "decision_maker", label: "Decision maker" },
];
const PARTY_ROLE_OPTIONS: readonly FilterOption[] = [
  { value: "billing_contact", label: "Billing contact" },
  { value: "decision_maker", label: "Decision maker" },
  { value: "adverse_party", label: "Adverse party" },
  { value: "opposing_counsel", label: "Opposing counsel" },
  { value: "co_counsel", label: "Co-counsel" },
  { value: "related_party", label: "Related party" },
  { value: "witness", label: "Witness" },
  { value: "expert", label: "Expert" },
  { value: "referral_source", label: "Referral source" },
];

const SEGMENT: FilterProperty = { key: "segment", label: "Segment", type: "segment", column: "segment_ids" };

/** In the order the property picker lists them. */
export const CLIENT_PROPERTIES: readonly FilterProperty[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "status", label: "Status", type: "choice", options: CLIENT_STATUS_OPTIONS },
  {
    key: "kind",
    label: "Client type",
    type: "choice",
    options: [
      { value: "person", label: "Individual" },
      { value: "organization", label: "Organization" },
    ],
  },
  { key: "responsible_id", label: "Responsible attorney", type: "member" },
  { key: "originating_id", label: "Originating attorney", type: "member" },
  { key: "practice_area", label: "Practice area", type: "choice" },
  { key: "matters", label: "Matters", type: "matter", column: "matter_kinds" },
  SEGMENT,
  { key: "email", label: "Email", type: "text" },
  { key: "phone", label: "Phone", type: "text" },
  { key: "domain", label: "Website", type: "text" },
  { key: "industry", label: "Industry", type: "text" },
  { key: "source", label: "Source", type: "text" },
  { key: "address", label: "Address", type: "text" },
  { key: "ai_consent", label: "AI consent", type: "boolean" },
  { key: "client_since", label: "Client since", type: "date" },
  { key: "last_activity_at", label: "Last activity", type: "datetime" },
  { key: "created_at", label: "Created", type: "datetime" },
  { key: "open_matters", label: "Open matters", type: "number" },
  { key: "intake_matters", label: "Matters in intake", type: "number" },
  { key: "overdue_tasks", label: "Overdue tasks", type: "number" },
  { key: "unanswered_emails", label: "Unanswered emails", type: "number" },
  { key: "stalled_matters", label: "Stalled matters", type: "number" },
  { key: "attention", label: "Needs attention", type: "boolean", anyOf: ["overdue_tasks", "unanswered_emails", "stalled_matters", "overdue_invoices"] },
];

export const PERSON_PROPERTIES: readonly FilterProperty[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "email", label: "Email", type: "text" },
  { key: "phone", label: "Phone", type: "text" },
  { key: "title", label: "Job title", type: "text" },
  { key: "company", label: "Company", type: "text" },
  { key: "client_name", label: "Client", type: "text" },
  {
    key: "record",
    label: "Type",
    type: "choice",
    options: [
      { value: "person", label: "Person" },
      { value: "client", label: "Individual client" },
    ],
  },
  { key: "contact_roles", label: "Roles at a client", type: "tags", options: CONTACT_ROLE_OPTIONS },
  { key: "party_roles", label: "Roles on matters", type: "tags", options: PARTY_ROLE_OPTIONS },
  SEGMENT,
  { key: "last_activity_at", label: "Last activity", type: "datetime" },
  { key: "created_at", label: "Created", type: "datetime" },
];

export const MATTER_PROPERTIES: readonly FilterProperty[] = [
  { key: "name", label: "Name", type: "text" },
  { key: "number", label: "Number", type: "text" },
  { key: "status", label: "Status", type: "choice", options: MATTER_STATUS_OPTIONS },
  { key: "client_name", label: "Client", type: "text" },
  { key: "client_status", label: "Client status", type: "choice", options: CLIENT_STATUS_OPTIONS },
  { key: "practice_area", label: "Practice area", type: "choice" },
  { key: "lead_id", label: "Lead attorney", type: "member" },
  { key: "originating_id", label: "Originating attorney", type: "member" },
  { key: "stage_name", label: "Stage", type: "text" },
  { key: "fee_terms", label: "Fee terms", type: "choice", options: FEE_TERMS },
  { key: "conflicts_status", label: "Conflicts", type: "choice", options: CONFLICTS_STATUSES },
  { key: "engagement_status", label: "Engagement", type: "choice", options: ENGAGEMENT_STATUSES },
  { key: "jurisdiction", label: "Jurisdiction", type: "text" },
  { key: "party_roles", label: "Parties", type: "tags", options: PARTY_ROLE_OPTIONS },
  SEGMENT,
  { key: "stalled", label: "Stalled", type: "boolean" },
  { key: "opened_on", label: "Opened", type: "date" },
  { key: "closed_on", label: "Closed", type: "date" },
  { key: "next_task_due", label: "Next task due", type: "datetime" },
  { key: "last_activity_at", label: "Last activity", type: "datetime" },
  { key: "created_at", label: "Created", type: "datetime" },
];

/** The most conditions More, or one group, holds. */
export const MAX_CONDITIONS = 10;
export const MAX_GROUPS = 5;
const MAX_RAW = 10_000;
const MAX_TEXT = 200;
const MAX_CHOICE = 100;
const MAX_LIST = 50;
const MAX_DAYS = 3650;
const MAX_NUMBER = 1e9;
/** What a firm's own number can hold (20261223000900_custom_properties). */
const MAX_DECIMAL = 1e15;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A value that can't be used: its condition is dropped. */
const INVALID = Symbol("invalid");
type Cleaned = unknown | typeof INVALID;

const isDay = (v: unknown): v is string => typeof v === "string" && DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

/** A list from a list or a single value, its strings trimmed, empty ones and repeats left out. */
function strings(value: unknown, max: number): string[] | null {
  const raw = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const s = v.trim();
    if (!s || s.length > max || out.includes(s)) continue;
    out.push(s);
    if (out.length === MAX_LIST) break;
  }
  return raw.length ? out : null;
}

function number(value: unknown, max = MAX_NUMBER): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
}

function days(value: unknown): number | null {
  const n = number(value);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= MAX_DAYS ? n : null;
}

/** The value as it's kept, or INVALID. Operators without a value keep none. */
function clean(property: FilterProperty, op: Op, value: unknown): Cleaned {
  if (op === "known" || op === "unknown") return undefined;
  switch (property.type) {
    case "text": {
      if (typeof value !== "string") return INVALID;
      const s = value.trim();
      return s && s.length <= MAX_TEXT ? s : INVALID;
    }
    case "choice":
    case "tags": {
      const allowed = property.options?.map((o) => o.value);
      const list = strings(value, MAX_CHOICE)?.filter((v) => !allowed || allowed.includes(v));
      return list?.length ? list : INVALID;
    }
    case "member": {
      const list = strings(value, 40)
        ?.map((v) => v.toLowerCase())
        .filter((v) => v === "me" || UUID.test(v));
      return list?.length ? [...new Set(list)] : INVALID;
    }
    case "number":
      return number(value) ?? INVALID;
    case "decimal":
      return number(value, MAX_DECIMAL) ?? INVALID;
    case "date":
    case "datetime":
      if (op === "last_days" || op === "over_days") return days(value) ?? INVALID;
      return isDay(value) ? value : INVALID;
    case "boolean":
      return typeof value === "boolean" ? value : INVALID;
    case "matter": {
      if (value === undefined || value === null) return { status: [], practice: [] };
      if (typeof value !== "object" || Array.isArray(value)) return INVALID;
      const { status, practice } = value as { status?: unknown; practice?: unknown };
      const asked = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null);
      const statuses = (status === undefined || status === null ? [] : (strings(status, 20) ?? [])).filter((s) =>
        MATTER_STATUS_OPTIONS.some((o) => o.value === s),
      );
      const areas = practice === undefined || practice === null ? [] : (strings(practice, MAX_CHOICE) ?? []);
      // Something was asked for and none of it can be used: dropping the condition beats widening it to any matter.
      if ((asked(status) && !statuses.length) || (asked(practice) && !areas.length)) return INVALID;
      return { status: statuses, practice: areas };
    }
    case "segment":
      return typeof value === "string" && UUID.test(value.trim()) ? value.trim().toLowerCase() : INVALID;
  }
}

const byKey = (properties: readonly FilterProperty[]) => new Map(properties.map((p) => [p.key, p]));

/** What a firm's own property can be filtered with, whatever its type (see custom-properties' FILTER_TYPE). */
const CUSTOM_OPS: ReadonlySet<string> = new Set((["text", "choice", "member", "decimal", "date"] as const).flatMap((t) => OPS_BY_TYPE[t]));

/** A value as plain as a firm's own property's filter holds: some text, a number, or a short list of text. */
function plainValue(value: unknown): Cleaned {
  if (typeof value === "string") {
    const s = value.trim();
    return s && s.length <= MAX_TEXT ? s : INVALID;
  }
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= MAX_DECIMAL ? value : INVALID;
  if (!Array.isArray(value) || !value.length || value.length > MAX_CHOICE) return INVALID;
  const out: string[] = [];
  for (const v of value) {
    const s = typeof v === "string" ? v.trim() : "";
    if (!s || s.length > MAX_TEXT) return INVALID;
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

/**
 * A condition on one of the firm's own properties that the list doesn't name, kept by its shape. The address is
 * read without the firm's properties; the live property checks it before it narrows anything (render), so one
 * that's archived, or never was, narrows nothing and works again once the property is restored.
 */
function customShape(key: string, op: string, value: unknown): Condition | null {
  if (customKey(key) === null || !CUSTOM_OPS.has(op)) return null;
  if (op === "known" || op === "unknown") return { property: key, op: op as Op };
  const kept = plainValue(value);
  return kept === INVALID ? null : { property: key, op: op as Op, value: kept };
}

/** A condition as it's kept, or null when it can't be used. `keepCustom`: a firm's own property not in the list is kept by its shape. */
function normalize(condition: unknown, properties: ReadonlyMap<string, FilterProperty>, keepCustom = false): Condition | null {
  let key: unknown;
  let op: unknown;
  let value: unknown;
  if (Array.isArray(condition)) {
    if (condition.length < 2 || condition.length > 3) return null;
    [key, op, value] = condition;
  } else if (condition && typeof condition === "object") {
    ({ property: key, op, value } = condition as Condition);
  } else return null;
  if (typeof key !== "string" || typeof op !== "string") return null;
  const property = properties.get(key);
  if (!property) return keepCustom ? customShape(key, op, value) : null;
  if (!(OPS_BY_TYPE[property.type] as readonly string[]).includes(op)) return null;
  const kept = clean(property, op as Op, value);
  if (kept === INVALID) return null;
  return kept === undefined ? { property: key, op: op as Op } : { property: key, op: op as Op, value: kept };
}

/**
 * The condition as the address would keep it, or null when it can't be used yet: an editor applies only what's whole.
 * One on a firm's own property the list doesn't offer (an archived one) is kept as the address keeps it.
 */
export function normalizeCondition(condition: Condition, properties: readonly FilterProperty[]): Condition | null {
  return normalize(condition, byKey(properties), true);
}

function parseJson(raw: string | null): unknown {
  if (!raw || raw.length > MAX_RAW) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function conditionList(raw: unknown, properties: ReadonlyMap<string, FilterProperty>): Condition[] {
  if (!Array.isArray(raw)) return [];
  const out: Condition[] = [];
  for (const item of raw) {
    const condition = normalize(item, properties, true);
    if (condition) out.push(condition);
    if (out.length === MAX_CONDITIONS) break;
  }
  return out;
}

/** The More chips from the address: at most 10, anything unusable dropped. */
export function parseConditions(raw: string | null, properties: readonly FilterProperty[]): Condition[] {
  return conditionList(parseJson(raw), byKey(properties));
}

/** Advanced filters' groups from the address: at most 5 of at most 10, empty groups dropped. */
export function parseGroups(raw: string | null, properties: readonly FilterProperty[]): Condition[][] {
  const json = parseJson(raw);
  if (!Array.isArray(json)) return [];
  const map = byKey(properties);
  const out: Condition[][] = [];
  for (const group of json) {
    const conditions = conditionList(group, map);
    if (conditions.length) out.push(conditions);
    if (out.length === MAX_GROUPS) break;
  }
  return out;
}

const tuple = (c: Condition) => (c.value === undefined ? [c.property, c.op] : [c.property, c.op, c.value]);

/** The More chips as compact JSON for the address, or null when there are none. */
export function conditionsParam(conditions: readonly Condition[]): string | null {
  return conditions.length ? JSON.stringify(conditions.map(tuple)) : null;
}

/** The groups as compact JSON for the address, or null when none has a condition. */
export function groupsParam(groups: readonly (readonly Condition[])[]): string | null {
  const kept = groups.filter((g) => g.length);
  return kept.length ? JSON.stringify(kept.map((g) => g.map(tuple))) : null;
}

/** A value's place in the SQL: the caller keeps the value and returns its placeholder ($n). */
export type Bind = (value: unknown) => string;

/** Text matched as itself: a regular expression's special characters stand for themselves. */
const literal = (text: string) => text.replace(/[.^$*+?()[\]{}|\\]/g, "\\$&");
const orEmpty = (column: string, test: string) => `${column} is null or ${test}`;

/** A calendar day in a time zone, as YYYY-MM-DD. */
function dayIn(at: Date, timeZone: string): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at)) {
    p[part.type] = part.value;
  }
  return `${p.year}-${p.month}-${p.day}`;
}
const nextDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

function dateCondition(column: string, type: "date" | "datetime", op: Op, value: unknown, ctx: FilterContext, bind: Bind): string | null {
  const { now, timeZone } = ctx;
  if (type === "date") {
    // A date-only column compares days: the firm's days, whatever the server's clock says.
    const day = (d: string) => `${bind(d)}::date`;
    const back = (n: number) => day(dayIn(startOfDayBefore(now, n, timeZone), timeZone));
    switch (op) {
      case "on":
        return `${column} = ${day(value as string)}`;
      case "before":
        return `${column} < ${day(value as string)}`;
      case "after":
        return `${column} > ${day(value as string)}`;
      case "last_days":
        return `${column} >= ${back(value as number)} and ${column} <= ${back(0)}`;
      case "over_days":
        return `${column} < ${back(value as number)}`;
    }
    return null;
  }
  // A moment compares with the firm's midnights: "on Dec 4" is the firm's whole day.
  const at = (iso: string) => `${bind(iso)}::timestamptz`;
  const midnight = (day: string) => at(zonedTime(day, "00:00", timeZone));
  const startBack = (n: number) => at(startOfDayBefore(now, n, timeZone).toISOString());
  switch (op) {
    case "on":
      return `${column} >= ${midnight(value as string)} and ${column} < ${midnight(nextDay(value as string))}`;
    case "before":
      return `${column} < ${midnight(value as string)}`;
    case "after":
      return `${column} >= ${midnight(nextDay(value as string))}`;
    case "last_days":
      return `${column} >= ${startBack(value as number)} and ${column} < ${startBack(-1)}`;
    case "over_days":
      return `${column} < ${startBack(value as number)}`;
  }
  return null;
}

/** Whether a list column shares any of these values. */
const overlaps = (column: string, values: readonly string[], bind: Bind) => `${column} && ${bind(values)}::text[]`;

function matterCondition(op: Op, fact: MatterFact, bind: Bind): string {
  const statuses = fact.status;
  const areas = fact.practice.map((p) => fold(p));
  const test = (sql: string) => (op === "has_none" ? `not (${sql})` : sql);
  if (statuses.length && areas.length) return test(overlaps("matter_kinds", statuses.flatMap((s) => areas.map((a) => `${s}|${a}`)), bind));
  if (statuses.length) return test(overlaps("matter_statuses", statuses, bind));
  if (areas.length) return test(overlaps("matter_practices", areas, bind));
  return op === "has_none" ? "matter_statuses = '{}'" : "matter_statuses <> '{}'";
}

/** Matches no record: what a segment no one can be in holds. */
const NO_ONE = "false";

function segmentCondition(op: Op, id: string, properties: readonly FilterProperty[], ctx: FilterContext, bind: Bind): string | null {
  const segment = ctx.segments.get(id);
  // A segment that's gone, or isn't this firm's, holds no one: being in it matches nothing, and not
  // being in it narrows nothing. Never left out, which would make the list every record in the firm.
  if (!segment) return op === "in" ? NO_ONE : null;
  if (segment.kind === "fixed") {
    const member = `segment_ids @> array[${bind(segment.id)}]::uuid[]`;
    return op === "not_in" ? `not (${member})` : member;
  }
  // A segment from filters is its own filters, fixed segments in them included. One from filters
  // inside another can't be saved (segmentKeepProblem); one kept from before holds no one.
  if (ctx.inSegment) return NO_ONE;
  const params = new URLSearchParams(segment.params ?? "");
  const inner = build(
    { more: parseConditions(params.get("more"), properties), adv: parseGroups(params.get("adv"), properties) },
    properties,
    { ...ctx, inSegment: true },
    bind,
  );
  // No filters holds every record, so being in it narrows nothing, and not being in it holds nothing.
  if (!inner) return op === "in" ? null : NO_ONE;
  return op === "in" ? inner : `not (${inner})`;
}

/** Whether a list's conditions name a segment that was deleted (or isn't the firm's), or one made from filters. */
export function namedSegments(conditions: readonly Condition[], live: ReadonlyMap<string, { kind: Segment["kind"] }>): { deleted: boolean; fromFilters: boolean } {
  const named = { deleted: false, fromFilters: false };
  for (const c of conditions) {
    if (c.property !== "segment" || typeof c.value !== "string") continue;
    const segment = live.get(c.value);
    if (!segment) named.deleted = true;
    else if (segment.kind === "filter") named.fromFilters = true;
  }
  return named;
}

/** Why a new segment from filters can't keep these conditions, for the segments they name; null if it can. */
export function segmentKeepProblem(conditions: readonly Condition[], live: ReadonlyMap<string, { kind: Segment["kind"] }>): string | null {
  const named = namedSegments(conditions, live);
  if (named.deleted) return "A segment in these filters was deleted. Remove it, then save.";
  if (named.fromFilters) return "A segment from filters can't include another segment from filters. Add its filters instead.";
  return null;
}

function render(condition: Condition, map: ReadonlyMap<string, FilterProperty>, properties: readonly FilterProperty[], ctx: FilterContext, bind: Bind): string | null {
  const kept = normalize(condition, map);
  if (!kept) return null;
  const property = map.get(kept.property)!;
  const column = property.column ?? property.key;
  const { op, value } = kept;
  // A list with nothing in it is empty, not unknown: the index views hold '{}' for none.
  if (property.type === "tags" && (op === "known" || op === "unknown")) return op === "known" ? `${column} <> '{}'` : orEmpty(column, `${column} = '{}'`);
  if (op === "known") return `${column} is not null`;
  if (op === "unknown") return `${column} is null`;
  switch (property.type) {
    case "text": {
      const pattern = bind(op === "is" || op === "is_not" ? `^${literal(value as string)}$` : literal(value as string));
      return op === "contains" || op === "is" ? `${column} ~* ${pattern}` : orEmpty(column, `${column} !~* ${pattern}`);
    }
    case "choice":
    case "member": {
      const values = (value as string[]).map((v) => (v === "me" ? ctx.me : v));
      const any = `${column}::text = any(${bind(values)}::text[])`;
      return op === "any" ? any : orEmpty(column, `not (${any})`);
    }
    case "number": {
      // Every number filtered is a count, a whole number: more than 2.5 is more than 2, less than 2.5
      // is less than 3, and exactly 2.5 is no one. A decimal never reaches the database as one.
      const n = value as number;
      if (op === "gt") return `${column} > ${bind(Math.floor(n))}`;
      if (op === "lt") return `${column} < ${bind(Math.ceil(n))}`;
      return Number.isInteger(n) ? `${column} = ${bind(n)}` : NO_ONE;
    }
    case "decimal":
      return `${column} ${op === "gt" ? ">" : op === "lt" ? "<" : "="} ${bind(value as number)}`;
    case "date":
    case "datetime":
      return dateCondition(column, property.type, op, value, ctx, bind);
    case "boolean":
      if (property.anyOf) {
        const counts = property.anyOf;
        return value ? counts.map((c) => `${c} > 0`).join(" or ") : counts.map((c) => `${c} = 0`).join(" and ");
      }
      return `${column} is ${value ? "true" : "false"}`;
    case "tags": {
      const values = value as string[];
      if (op === "all") return `${column} @> ${bind(values)}::text[]`;
      return op === "none" ? `not (${overlaps(column, values, bind)})` : overlaps(column, values, bind);
    }
    case "matter":
      return matterCondition(op, value as MatterFact, bind);
    case "segment":
      return segmentCondition(op, value as string, properties, ctx, bind);
  }
}

function build(
  filters: { more: readonly Condition[]; adv: readonly (readonly Condition[])[] },
  properties: readonly FilterProperty[],
  ctx: FilterContext,
  bind: Bind,
): string | null {
  const map = byKey(properties);
  const all = (parts: readonly string[]) => parts.map((p) => `(${p})`).join(" and ");
  const rendered = (conditions: readonly Condition[]) =>
    conditions
      .map((c) => render(c, map, properties, ctx, bind))
      .filter((c): c is string => c !== null)
      .slice(0, MAX_CONDITIONS);
  const more = rendered(filters.more);
  const groups = filters.adv
    .map(rendered)
    .filter((g) => g.length)
    .slice(0, MAX_GROUPS);
  const anyGroup = groups.length ? groups.map((g) => `(${all(g)})`).join(" or ") : null;
  const parts = [...more, ...(anyGroup ? [anyGroup] : [])];
  return parts.length ? all(parts) : null;
}

/**
 * The More chips and Advanced filters' groups as one SQL condition over an index view: every chip,
 * and any one group: `(<chip>) and (<chip>) and ((<group 1>) or (<group 2>))`, always one condition
 * however it's joined to others. Null when nothing narrows the index. Columns come from the property lists, never from the address; every value goes
 * through `bind` as a parameter, and text matches as itself, so no value widens the query or breaks it.
 */
export function filterToSql(
  filters: { more: readonly Condition[]; adv: readonly (readonly Condition[])[] },
  properties: readonly FilterProperty[],
  ctx: FilterContext,
  bind: Bind,
): string | null {
  return build(filters, properties, ctx, bind);
}

/**
 * What a view doesn't keep: the search, the page, how someone likes to see the list whatever the
 * view (the page size, Table or Board, the board's pipeline), which view is open, and the saved view itself.
 */
const UNSAVED = new Set(["q", "page", "pageSize", "layout", "pipeline", "view", "saved"]);
/** Lists whose order is the point; every other list of words is a set. */
const ORDERED = new Set(["sort", "cols", "card"]);

function canonical(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) {
    const items = value.map((v) => canonical(v));
    return !ORDERED.has(key) && items.every((i) => typeof i === "string") ? [...(items as string[])].sort() : items;
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .map((k) => [k, canonical((value as Record<string, unknown>)[k], k)]),
    );
  }
  return value;
}

/** Whether two parsed queries show the same view: the same filters, columns and sort. */
export function sameState<T extends object>(a: T, b: T): boolean {
  const kept = (query: T) => canonical(Object.fromEntries(Object.entries(query).filter(([k]) => !UNSAVED.has(k))));
  return JSON.stringify(kept(a)) === JSON.stringify(kept(b));
}
