import { CLIENT_TABLE, colsFor, shownColumns } from "./columns";
import {
  CLIENT_PROPERTIES,
  conditionsParam,
  groupsParam,
  MATTER_PROPERTIES,
  MAX_CONDITIONS,
  MAX_GROUPS,
  parseConditions,
  parseGroups,
  PERSON_PROPERTIES,
  sameState,
  type Condition,
} from "./filters";
import { customKey } from "./custom-properties";
import { CONTACT_ROLES, type EditableObject } from "./properties";
import { startOfDayBefore } from "./time";

/*
 * The clients index lives in its URL: a view, a search, filters, a sort and a page. Parsing is
 * forgiving, because people edit URLs and share old links: anything it can't use falls back to
 * the default instead of failing. Serializing leaves defaults out, so the plain index is /clients.
 */

export type ClientStatus = "lead" | "client" | "former";

/** "attention": an overdue task, a client email left unanswered for two days, or a matter stalled in its stage. */
export type ClientView = "all" | "mine" | "leads" | "attention";

export type ClientSortKey = "name" | "attorney" | "status" | "matters" | "last_activity" | "created";
/** A firm's own property as a sort names it ("properties.tier"). The server sorts by it only while it's live. */
export type CustomSortKey = `properties.${string}`;
export type SortDir = "asc" | "desc";
/** One column an index sorts by, and which way. */
export type SortSpec<K extends string = string> = { key: K; dir: SortDir };
export type ClientSort = SortSpec<ClientSortKey | CustomSortKey>;

/** Last activity: within 7 or 30 days, more than 30 or 90 days ago, or never. */
export type ActivityWindow = "7d" | "30d" | "over30d" | "over90d" | "never";

export type PageSize = 25 | 50 | 100;

/** A column the table shows, in order, and its width in pixels when someone resized it. */
export interface ColumnSpec {
  key: string;
  width: number | null;
}

/** A saved view: its id, and what it keeps, as an address keeps it. */
export interface SavedViewRef {
  id: string;
  params: string;
}

/**
 * What every index's address carries besides its own quick filters: the More chips, Advanced
 * filters' groups, the columns (null: the default ones), and the saved view on screen.
 */
export interface ViewState {
  more: Condition[];
  adv: Condition[][];
  cols: ColumnSpec[] | null;
  /**
   * The saved view on screen, with what it keeps; null on a built-in view. While the screen shows
   * what it keeps, its address is just `view=<id>`; once changed, the address carries everything and
   * says `edited=1`, so Back, reload and a copied link show what's on screen.
   */
  saved: SavedViewRef | null;
}

export interface ClientQuery extends ViewState {
  view: ClientView;
  q: string;
  /** Responsible attorneys, by user id. */
  attorney: string[];
  status: ClientStatus[];
  practice: string[];
  activity: ActivityWindow | null;
  /** One or two keys; the second breaks ties in the first. */
  sort: ClientSort[];
  page: number;
  pageSize: PageSize;
}

export const CLIENT_VIEWS: readonly ClientView[] = ["all", "mine", "leads", "attention"];
/** What each built-in view is called: on its tab, and in an export's file name. */
export const CLIENT_VIEW_NAMES: Readonly<Record<ClientView, string>> = { all: "All clients", mine: "My clients", leads: "Leads", attention: "Needs attention" };
export const CLIENT_STATUSES: readonly ClientStatus[] = ["lead", "client", "former"];
export const CLIENT_SORT_KEYS: readonly ClientSortKey[] = ["name", "attorney", "status", "matters", "last_activity", "created"];
export const ACTIVITY_WINDOWS: readonly ActivityWindow[] = ["7d", "30d", "over30d", "over90d", "never"];
export const PAGE_SIZES: readonly PageSize[] = [25, 50, 100];

/** Frozen all the way down, so editing a query in place can never change the default. */
function frozen<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) frozen(inner);
    Object.freeze(value);
  }
  return value;
}

export const DEFAULT_CLIENT_QUERY: ClientQuery = frozen<ClientQuery>({
  view: "all",
  q: "",
  attorney: [],
  status: [],
  practice: [],
  activity: null,
  sort: [{ key: "name", dir: "asc" }],
  page: 1,
  pageSize: 25,
  more: [],
  adv: [],
  cols: null,
  saved: null,
});

const MAX_SEARCH = 200;

/**
 * A search as the index runs it: trimmed, and at most 200 characters. The search box compares what
 * it sent with what comes back through this, so "smith " coming back as "smith" isn't mistaken for
 * someone else changing the search.
 */
export function normalizeSearch(q: string): string {
  return q.trim().slice(0, MAX_SEARCH).trim();
}
const MAX_SORT_KEYS = 2;
const MAX_VALUES = 20;
const MAX_PRACTICE = 100;
const MAX_PAGE = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const oneOf = <T extends string>(allowed: readonly T[], value: string | null): T | null =>
  value !== null && (allowed as readonly string[]).includes(value) ? (value as T) : null;

/** The distinct usable values of a repeated parameter, in the order they first appear. */
function many<T extends string>(params: URLSearchParams, name: string, keep: (value: string) => T | null): T[] {
  const out: T[] = [];
  for (const raw of params.getAll(name)) {
    const value = keep(raw);
    if (value !== null && !out.includes(value)) out.push(value);
    if (out.length === MAX_VALUES) break;
  }
  return out;
}

/**
 * The URL's sort ("-" first means descending): keys this index knows, and a custom property's kept by its shape,
 * as a custom filter is. Or its default.
 */
function parseSort<K extends string>(params: URLSearchParams, keys: readonly K[], fallback: readonly SortSpec<K>[]): SortSpec<K | CustomSortKey>[] {
  const sort: SortSpec<K | CustomSortKey>[] = [];
  for (const part of params.getAll("sort").join(",").split(",")) {
    const token = part.trim();
    const desc = token.startsWith("-");
    const name = desc ? token.slice(1) : token;
    const key = oneOf(keys, name) ?? (customKey(name) !== null ? (name as CustomSortKey) : null);
    if (!key || sort.some((s) => s.key === key)) continue;
    sort.push({ key, dir: desc ? "desc" : "asc" });
    if (sort.length === MAX_SORT_KEYS) break;
  }
  return sort.length ? sort : fallback.map((s) => ({ ...s }));
}

const COLUMN_KEY = /^[a-z][a-z_]{0,39}$/;
/** At most 40 columns. A view's custom columns are read with one jsonb_build_object, two arguments a key, and
 *  Postgres takes at most 100 arguments a function: past 50, customValuesSql must build the object in parts. */
const MAX_COLUMNS = 40;
export const MIN_COLUMN_WIDTH = 96;
export const MAX_COLUMN_WIDTH = 480;

/** "name:240,status,properties.tier:180": known-looking keys (a firm's own property's too) once each, widths kept between 96 and 480 pixels. */
function parseCols(raw: string | null): ColumnSpec[] | null {
  if (raw === null) return null;
  const out: ColumnSpec[] = [];
  for (const part of raw.slice(0, 4000).split(",")) {
    const [rawKey = "", rawWidth, ...rest] = part.split(":");
    const key = rawKey.trim();
    if (rest.length || !(COLUMN_KEY.test(key) || customKey(key) !== null) || out.some((c) => c.key === key)) continue;
    const width = rawWidth === undefined || !rawWidth.trim() ? null : Number(rawWidth);
    if (width !== null && !Number.isFinite(width)) continue;
    out.push({ key, width: width === null ? null : Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width))) });
    if (out.length === MAX_COLUMNS) break;
  }
  return out.length ? out : null;
}

const colsParam = (cols: readonly ColumnSpec[]) => cols.map((c) => (c.width === null ? c.key : `${c.key}:${c.width}`)).join(",");

/** The More chips, the groups and the columns, for any index's properties. A saved view is looked up apart (see openSavedView). */
function parseViewState(params: URLSearchParams, properties: Parameters<typeof parseConditions>[1]): ViewState {
  return {
    more: parseConditions(params.get("more"), properties),
    adv: parseGroups(params.get("adv"), properties),
    cols: parseCols(params.get("cols")),
    saved: null,
  };
}

function writeViewState(params: URLSearchParams, query: ViewState): void {
  const more = conditionsParam(query.more);
  if (more) params.set("more", more);
  const adv = groupsParam(query.adv);
  if (adv) params.set("adv", adv);
  if (query.cols?.length) params.set("cols", colsParam(query.cols));
}

/** What's the person's, not the view's: the search, the page, and how they like to see the list. */
const PERSONAL = ["q", "page", "pageSize", "layout", "pipeline"] as const;
/** What a saved view's address keeps of its own while it shows what the view keeps. */
const ADDRESS_ONLY = ["view", ...PERSONAL] as const;

/**
 * A saved view's address: just the view, with the search, the page and how the person likes to see
 * the list, while the screen shows what the view keeps; everything, marked `edited=1`, once it's changed.
 */
function savedAddress<Q extends ViewState>(params: URLSearchParams, query: Q, parse: (params: URLSearchParams) => Q): URLSearchParams {
  if (!query.saved) return params;
  if (!sameState(query, parse(new URLSearchParams(query.saved.params)))) {
    params.set("edited", "1");
    return params;
  }
  const out = new URLSearchParams();
  for (const key of ADDRESS_ONLY) {
    const value = params.get(key);
    if (value !== null) out.set(key, value);
  }
  return out;
}

/** The saved view an address asks for, by id, and whether the address carries everything (it was changed). */
export function askedView(params: URLSearchParams): { id: string; edited: boolean } | null {
  const id = uuidOrNull(params.get("view"));
  return id ? { id, edited: params.get("edited") === "1" } : null;
}

/**
 * The query for a saved view the address asked for: what the view keeps, with the address's search,
 * page and the rest that's the person's (see PERSONAL); or, once changed, the address itself.
 */
export function openSavedView<Q extends ViewState>(parse: (params: URLSearchParams) => Q, view: SavedViewRef, address: URLSearchParams): Q {
  const edited = address.get("edited") === "1";
  const params = new URLSearchParams(edited ? address : view.params);
  if (!edited) {
    for (const key of PERSONAL) {
      const value = address.get(key);
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
  }
  params.delete("view");
  return { ...parse(params), saved: { id: view.id, params: view.params } };
}

/** A built-in view's filter, kept as a More chip when the view is saved: null when More is already full. */
function withViewFilter(more: readonly Condition[], filter: Condition | undefined): Condition[] | null {
  if (!filter) return [...more];
  return more.length < MAX_CONDITIONS ? [...more, filter] : null;
}

function parsePage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return page >= 1 ? Math.min(page, MAX_PAGE) : 1;
}

export function parseClientQuery(params: URLSearchParams): ClientQuery {
  return {
    view: oneOf(CLIENT_VIEWS, params.get("view")) ?? "all",
    q: normalizeSearch(params.get("q") ?? ""),
    attorney: many(params, "attorney", (v) => (UUID.test(v.trim()) ? v.trim().toLowerCase() : null)),
    status: many(params, "status", (v) => oneOf(CLIENT_STATUSES, v)),
    practice: many(params, "practice", (v) => v.trim().slice(0, MAX_PRACTICE) || null),
    activity: oneOf(ACTIVITY_WINDOWS, params.get("activity")),
    sort: parseSort(params, CLIENT_SORT_KEYS, DEFAULT_CLIENT_QUERY.sort),
    page: parsePage(params.get("page")),
    pageSize: parsePageSize(params.get("pageSize")),
    ...parseViewState(params, CLIENT_PROPERTIES),
  };
}

function parsePageSize(value: string | null): PageSize {
  const size = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(size) ? (size as PageSize) : 25;
}

const sortParam = (sort: readonly SortSpec[]) => sort.map((s) => (s.dir === "desc" ? `-${s.key}` : s.key)).join(",");

export function clientQueryToParams(query: ClientQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.saved) params.set("view", query.saved.id);
  else if (query.view !== "all") params.set("view", query.view);
  if (query.q.trim()) params.set("q", query.q.trim());
  for (const id of query.attorney) params.append("attorney", id);
  for (const status of query.status) params.append("status", status);
  for (const practice of query.practice) params.append("practice", practice);
  if (query.activity) params.set("activity", query.activity);
  const sort = sortParam(query.sort);
  if (sort && sort !== sortParam(DEFAULT_CLIENT_QUERY.sort)) params.set("sort", sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
  writeViewState(params, query);
  return savedAddress(params, query, parseClientQuery);
}

/** What a built-in view narrows to, as a chip a view saved from it keeps. */
const CLIENT_VIEW_FILTERS: Partial<Record<ClientView, Condition>> = {
  mine: { property: "responsible_id", op: "any", value: ["me"] },
  leads: { property: "status", op: "any", value: ["lead"] },
  attention: { property: "attention", op: "is", value: true },
};

/**
 * What a view saved from this query keeps, as an address keeps it: its filters, columns and sort,
 * with a built-in view's own filter made a More chip. Never the search, the page or the page size.
 * Null when that chip has no room in More.
 */
export function clientViewParams(query: ClientQuery): string | null {
  const more = withViewFilter(query.more, CLIENT_VIEW_FILTERS[query.view]);
  // The view it becomes shows the plain defaults: the columns this one showed come along (Needs attention's why).
  const cols = query.cols ?? colsFor(CLIENT_TABLE, shownColumns(CLIENT_TABLE, null, query.view));
  return more && clientQueryToParams({ ...query, view: "all", saved: null, more, cols, q: "", page: 1, pageSize: 25 }).toString();
}

/*
 * The People index lives in its URL the same way: a view, a search, a role filter, a sort and a page.
 */

/** Everyone; contacts at a client; individual clients; or the parties and counsel on the firm's matters. */
export type PersonView = "all" | "contacts" | "individuals" | "parties";
export type PersonSortKey = "name" | "client" | "last_activity" | "created";

/** A role someone has at a client (contact roles), or on a matter (party roles). Both narrow People. */
export type PersonRole =
  | "primary_contact"
  | "billing_contact"
  | "decision_maker"
  | "adverse_party"
  | "opposing_counsel"
  | "co_counsel"
  | "related_party"
  | "witness"
  | "expert"
  | "referral_source";

export interface PersonQuery extends ViewState {
  view: PersonView;
  q: string;
  /** Someone with any of these roles, at a client or on a matter. */
  role: PersonRole[];
  /** One or two keys; the second breaks ties in the first. */
  sort: SortSpec<PersonSortKey | CustomSortKey>[];
  page: number;
  pageSize: PageSize;
}

export const PERSON_VIEWS: readonly PersonView[] = ["all", "contacts", "individuals", "parties"];
export const PERSON_VIEW_NAMES: Readonly<Record<PersonView, string>> = {
  all: "All people",
  contacts: "Client contacts",
  individuals: "Individual clients",
  parties: "Parties and counsel",
};
/** An individual client where People's Client column would name a person's client. */
export const INDIVIDUAL_STATUS_NAMES: Readonly<Record<ClientStatus, string>> = {
  lead: "Individual lead",
  client: "Individual client",
  former: "Former individual client",
};
export const PERSON_SORT_KEYS: readonly PersonSortKey[] = ["name", "client", "last_activity", "created"];
/** In the order the Role filter lists them: roles at a client, then roles on a matter. */
export const PERSON_ROLES: readonly PersonRole[] = [
  "primary_contact",
  "billing_contact",
  "decision_maker",
  "adverse_party",
  "opposing_counsel",
  "co_counsel",
  "related_party",
  "witness",
  "expert",
  "referral_source",
];

export const DEFAULT_PERSON_QUERY: PersonQuery = frozen<PersonQuery>({
  view: "all",
  q: "",
  role: [],
  sort: [{ key: "name", dir: "asc" }],
  page: 1,
  pageSize: 25,
  more: [],
  adv: [],
  cols: null,
  saved: null,
});

export function parsePersonQuery(params: URLSearchParams): PersonQuery {
  return {
    view: oneOf(PERSON_VIEWS, params.get("view")) ?? "all",
    q: normalizeSearch(params.get("q") ?? ""),
    role: many(params, "role", (v) => oneOf(PERSON_ROLES, v)),
    sort: parseSort(params, PERSON_SORT_KEYS, DEFAULT_PERSON_QUERY.sort),
    page: parsePage(params.get("page")),
    pageSize: parsePageSize(params.get("pageSize")),
    ...parseViewState(params, PERSON_PROPERTIES),
  };
}

export function personQueryToParams(query: PersonQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.saved) params.set("view", query.saved.id);
  else if (query.view !== "all") params.set("view", query.view);
  if (query.q.trim()) params.set("q", query.q.trim());
  for (const role of query.role) params.append("role", role);
  const sort = sortParam(query.sort);
  if (sort && sort !== sortParam(DEFAULT_PERSON_QUERY.sort)) params.set("sort", sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
  writeViewState(params, query);
  return savedAddress(params, query, parsePersonQuery);
}

const PERSON_VIEW_FILTERS: Partial<Record<PersonView, Condition>> = {
  contacts: { property: "client_name", op: "known" },
  individuals: { property: "record", op: "any", value: ["client"] },
  parties: { property: "party_roles", op: "known" },
};

/** What a view saved from this query keeps (see clientViewParams). */
export function personViewParams(query: PersonQuery): string | null {
  const more = withViewFilter(query.more, PERSON_VIEW_FILTERS[query.view]);
  return more && personQueryToParams({ ...query, view: "all", saved: null, more, q: "", page: 1, pageSize: 25 }).toString();
}

/*
 * The Matters index lives in its URL as well, with two more things: Table or Board, and which
 * pipeline the board shows (none: the intake pipeline).
 */

export type MatterStatus = "intake" | "open" | "closed";
/** Every matter; the ones I lead; those still in intake; those sitting in a stage past its limit. */
export type MatterView = "all" | "mine" | "intake" | "stalled";
export type MatterSortKey = "number" | "name" | "client" | "opened" | "last_activity";
export type MatterLayout = "table" | "board";

export interface MatterQuery extends ViewState {
  view: MatterView;
  q: string;
  /** Lead attorneys, by user id. */
  lead: string[];
  practice: string[];
  status: MatterStatus[];
  /** One or two keys; the second breaks ties in the first. */
  sort: SortSpec<MatterSortKey | CustomSortKey>[];
  page: number;
  pageSize: PageSize;
  layout: MatterLayout;
  /** The pipeline the board shows, by id; null for the intake pipeline. */
  pipeline: string | null;
  /** The fields a board card shows, at most 4; null for the default ones. */
  card: MatterCardField[] | null;
}

export const MATTER_VIEWS: readonly MatterView[] = ["all", "mine", "intake", "stalled"];
export const MATTER_VIEW_NAMES: Readonly<Record<MatterView, string>> = { all: "All matters", mine: "My matters", intake: "Intake", stalled: "Stalled" };

/** The stage a matter shows: where it is in intake, its work stage once open, or the end it reached. */
export function matterStageLabel(row: { status: MatterStatus; intakeStage: string; workStage: string | null }): string {
  if (row.status === "intake") return `In intake · ${row.intakeStage}`;
  if (row.status === "open") return row.workStage ?? row.intakeStage;
  return row.intakeStage;
}
export const MATTER_STATUSES: readonly MatterStatus[] = ["intake", "open", "closed"];
export const MATTER_SORT_KEYS: readonly MatterSortKey[] = ["number", "name", "client", "opened", "last_activity"];
export const MATTER_LAYOUTS: readonly MatterLayout[] = ["table", "board"];

/** What a board card can show besides the matter's name and number. */
export type MatterCardField = "client" | "lead" | "practice" | "next_task" | "conflicts" | "engagement" | "jurisdiction" | "opened";
export const MATTER_CARD_FIELDS: readonly MatterCardField[] = ["client", "lead", "practice", "next_task", "conflicts", "engagement", "jurisdiction", "opened"];
export const MAX_CARD_FIELDS = 4;
/** What a card shows until someone chooses: its client, its lead attorney, its next task, and a conflict search waiting. */
export const DEFAULT_CARD_FIELDS: readonly MatterCardField[] = ["client", "lead", "next_task", "conflicts"];

/** "client,lead": known fields once each, at most 4; "card=" is a card with none. */
function parseCard(raw: string | null): MatterCardField[] | null {
  if (raw === null) return null;
  const out: MatterCardField[] = [];
  for (const part of raw.slice(0, 400).split(",")) {
    const field = oneOf(MATTER_CARD_FIELDS, part.trim());
    if (field && !out.includes(field)) out.push(field);
    if (out.length === MAX_CARD_FIELDS) break;
  }
  return out;
}

/** By number, the firm's own docket order: a client's matters together, oldest first. */
export const DEFAULT_MATTER_QUERY: MatterQuery = frozen<MatterQuery>({
  view: "all",
  q: "",
  lead: [],
  practice: [],
  status: [],
  sort: [{ key: "number", dir: "asc" }],
  page: 1,
  pageSize: 25,
  layout: "table",
  pipeline: null,
  more: [],
  adv: [],
  cols: null,
  saved: null,
  card: null,
});

const uuidOrNull = (value: string | null): string | null => {
  const id = value?.trim() ?? "";
  return UUID.test(id) ? id.toLowerCase() : null;
};

export function parseMatterQuery(params: URLSearchParams): MatterQuery {
  return {
    view: oneOf(MATTER_VIEWS, params.get("view")) ?? "all",
    q: normalizeSearch(params.get("q") ?? ""),
    lead: many(params, "lead", uuidOrNull),
    practice: many(params, "practice", (v) => v.trim().slice(0, MAX_PRACTICE) || null),
    status: many(params, "status", (v) => oneOf(MATTER_STATUSES, v)),
    sort: parseSort(params, MATTER_SORT_KEYS, DEFAULT_MATTER_QUERY.sort),
    page: parsePage(params.get("page")),
    pageSize: parsePageSize(params.get("pageSize")),
    layout: oneOf(MATTER_LAYOUTS, params.get("layout")) ?? "table",
    pipeline: uuidOrNull(params.get("pipeline")),
    ...parseViewState(params, MATTER_PROPERTIES),
    card: parseCard(params.get("card")),
  };
}

export function matterQueryToParams(query: MatterQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.saved) params.set("view", query.saved.id);
  else if (query.view !== "all") params.set("view", query.view);
  if (query.q.trim()) params.set("q", query.q.trim());
  for (const id of query.lead) params.append("lead", id);
  for (const practice of query.practice) params.append("practice", practice);
  for (const status of query.status) params.append("status", status);
  const sort = sortParam(query.sort);
  if (sort && sort !== sortParam(DEFAULT_MATTER_QUERY.sort)) params.set("sort", sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
  if (query.layout !== "table") params.set("layout", query.layout);
  if (query.pipeline) params.set("pipeline", query.pipeline);
  if (query.card) params.set("card", query.card.join(","));
  writeViewState(params, query);
  return savedAddress(params, query, parseMatterQuery);
}

const MATTER_VIEW_FILTERS: Partial<Record<MatterView, Condition>> = {
  mine: { property: "lead_id", op: "any", value: ["me"] },
  intake: { property: "status", op: "any", value: ["intake"] },
  stalled: { property: "stalled", op: "is", value: true },
};

/** What a view saved from this query keeps (see clientViewParams). */
export function matterViewParams(query: MatterQuery): string | null {
  const more = withViewFilter(query.more, MATTER_VIEW_FILTERS[query.view]);
  return more && matterQueryToParams({ ...query, view: "all", saved: null, more, q: "", page: 1, pageSize: 25, layout: "table", pipeline: null }).toString();
}

/*
 * A segment from filters keeps them as conditions, since that's all a Segment filter reads: the view's
 * own filter, the quick filters and the More chips as More chips, beside Advanced filters' groups.
 * Never the search, which is a lookup, not a list. "" when nothing narrows; null when the filters
 * don't fit (More holds 10 chips, Advanced filters 5 groups).
 */

/** Last activity's quick filter as the condition it means. */
export const ACTIVITY_CONDITIONS: Record<ActivityWindow, Condition> = {
  "7d": { property: "last_activity_at", op: "last_days", value: 7 },
  "30d": { property: "last_activity_at", op: "last_days", value: 30 },
  over30d: { property: "last_activity_at", op: "over_days", value: 30 },
  over90d: { property: "last_activity_at", op: "over_days", value: 90 },
  never: { property: "last_activity_at", op: "unknown" },
};

const anyOf = (property: string, values: readonly string[]): Condition[] => (values.length ? [{ property, op: "any", value: [...values] }] : []);

/** Where each index lives: People sits under Clients, as the Clients nav has it. */
export const INDEX_PATH: Readonly<Record<EditableObject, string>> = { client: "/clients", person: "/clients/people", matter: "/matters" };

/** Where a segment opens: its index, filtered by it. */
export function segmentHref(object: EditableObject, id: string): string {
  const more = conditionsParam([{ property: "segment", op: "in", value: id }]) ?? "";
  return `${INDEX_PATH[object]}?${new URLSearchParams({ more })}`;
}

/** The address of a segment's filters: chips and groups, if they fit. */
function segmentAddress(chips: (Condition | undefined)[], groups: readonly Condition[][]): string | null {
  const more = chips.filter((c): c is Condition => c !== undefined);
  if (more.length > MAX_CONDITIONS || groups.length > MAX_GROUPS || groups.some((g) => g.length > MAX_CONDITIONS)) return null;
  const params = new URLSearchParams();
  const chipsParam = conditionsParam(more);
  const groupsAt = groupsParam(groups);
  if (chipsParam) params.set("more", chipsParam);
  if (groupsAt) params.set("adv", groupsAt);
  return params.toString();
}

export function clientSegmentParams(query: ClientQuery): string | null {
  return segmentAddress(
    [
      CLIENT_VIEW_FILTERS[query.view],
      ...anyOf("responsible_id", query.attorney),
      ...anyOf("status", query.status),
      ...anyOf("practice_area", query.practice),
      query.activity ? ACTIVITY_CONDITIONS[query.activity] : undefined,
      ...query.more,
    ],
    query.adv,
  );
}

export function personSegmentParams(query: PersonQuery): string | null {
  // The Role filter matches roles at a client or on a matter, kept apart: either kind matches.
  const atClient = query.role.filter((r) => (CONTACT_ROLES as readonly string[]).includes(r));
  const onMatters = query.role.filter((r) => !(CONTACT_ROLES as readonly string[]).includes(r));
  const either = [...anyOf("contact_roles", atClient), ...anyOf("party_roles", onMatters)];
  const both = either.length === 2;
  const groups = both ? (query.adv.length ? query.adv : [[]]).flatMap((g) => either.map((c) => [...g, c])) : query.adv;
  return segmentAddress([PERSON_VIEW_FILTERS[query.view], ...(both ? [] : either), ...query.more], groups);
}

export function matterSegmentParams(query: MatterQuery): string | null {
  return segmentAddress(
    [MATTER_VIEW_FILTERS[query.view], ...anyOf("lead_id", query.lead), ...anyOf("practice_area", query.practice), ...anyOf("status", query.status), ...query.more],
    query.adv,
  );
}

/**
 * The sort after a click on a column header, as in HubSpot and spreadsheets. A click sorts by that
 * column alone (`first` is the way it sorts first: names A to Z, dates newest first), or turns the
 * first sort around when it's already first. Shift adds the column as the second sort, replaces
 * the second, or turns a sorted column around in place.
 */
export function toggleSort<K extends string>(sort: { key: K; dir: SortDir }[], key: K, first: SortDir, additive: boolean): { key: K; dir: SortDir }[] {
  const flip = (dir: SortDir): SortDir => (dir === "asc" ? "desc" : "asc");
  const at = sort.findIndex((s) => s.key === key);
  if (additive) {
    if (at >= 0) return sort.map((s, i) => (i === at ? { key: s.key, dir: flip(s.dir) } : { ...s }));
    return [...sort.slice(0, MAX_SORT_KEYS - 1).map((s) => ({ ...s })), { key, dir: first }];
  }
  if (at === 0) return [{ key, dir: flip(sort[0]!.dir) }, ...sort.slice(1).map((s) => ({ ...s }))];
  return [{ key, dir: first }];
}

export type ActivityBounds = { after: string } | { before: string } | { never: true };

/**
 * The last-activity condition for a window, in whole days of the firm's calendar: on or after the
 * midnight that starts the window, or strictly before it. "More than 30 days ago" leaves out
 * clients with no activity at all, which have their own window.
 */
export function activityBounds(window: ActivityWindow, now: Date, timeZone: string): ActivityBounds {
  const daysAgo = (days: number) => startOfDayBefore(now, days, timeZone).toISOString();
  switch (window) {
    case "7d":
      return { after: daysAgo(7) };
    case "30d":
      return { after: daysAgo(30) };
    case "over30d":
      return { before: daysAgo(30) };
    case "over90d":
      return { before: daysAgo(90) };
    case "never":
      return { never: true };
  }
}
