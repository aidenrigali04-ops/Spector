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
export type SortDir = "asc" | "desc";
/** One column an index sorts by, and which way. */
export type SortSpec<K extends string = string> = { key: K; dir: SortDir };
export type ClientSort = SortSpec<ClientSortKey>;

/** Last activity: within 7 or 30 days, more than 30 or 90 days ago, or never. */
export type ActivityWindow = "7d" | "30d" | "over30d" | "over90d" | "never";

export type PageSize = 25 | 50 | 100;

export interface ClientQuery {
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

/** The URL's sort, as keys this index knows ("-" first means descending), or its default. */
function parseSort<K extends string>(params: URLSearchParams, keys: readonly K[], fallback: readonly SortSpec<K>[]): SortSpec<K>[] {
  const sort: SortSpec<K>[] = [];
  for (const part of params.getAll("sort").join(",").split(",")) {
    const token = part.trim();
    const desc = token.startsWith("-");
    const key = oneOf(keys, desc ? token.slice(1) : token);
    if (!key || sort.some((s) => s.key === key)) continue;
    sort.push({ key, dir: desc ? "desc" : "asc" });
    if (sort.length === MAX_SORT_KEYS) break;
  }
  return sort.length ? sort : fallback.map((s) => ({ ...s }));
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
  };
}

function parsePageSize(value: string | null): PageSize {
  const size = Number(value);
  return (PAGE_SIZES as readonly number[]).includes(size) ? (size as PageSize) : 25;
}

const sortParam = (sort: readonly SortSpec[]) => sort.map((s) => (s.dir === "desc" ? `-${s.key}` : s.key)).join(",");

export function clientQueryToParams(query: ClientQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.view !== "all") params.set("view", query.view);
  if (query.q.trim()) params.set("q", query.q.trim());
  for (const id of query.attorney) params.append("attorney", id);
  for (const status of query.status) params.append("status", status);
  for (const practice of query.practice) params.append("practice", practice);
  if (query.activity) params.set("activity", query.activity);
  const sort = sortParam(query.sort);
  if (sort && sort !== sortParam(DEFAULT_CLIENT_QUERY.sort)) params.set("sort", sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
  return params;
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

export interface PersonQuery {
  view: PersonView;
  q: string;
  /** Someone with any of these roles, at a client or on a matter. */
  role: PersonRole[];
  /** One or two keys; the second breaks ties in the first. */
  sort: SortSpec<PersonSortKey>[];
  page: number;
  pageSize: PageSize;
}

export const PERSON_VIEWS: readonly PersonView[] = ["all", "contacts", "individuals", "parties"];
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
});

export function parsePersonQuery(params: URLSearchParams): PersonQuery {
  return {
    view: oneOf(PERSON_VIEWS, params.get("view")) ?? "all",
    q: normalizeSearch(params.get("q") ?? ""),
    role: many(params, "role", (v) => oneOf(PERSON_ROLES, v)),
    sort: parseSort(params, PERSON_SORT_KEYS, DEFAULT_PERSON_QUERY.sort),
    page: parsePage(params.get("page")),
    pageSize: parsePageSize(params.get("pageSize")),
  };
}

export function personQueryToParams(query: PersonQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.view !== "all") params.set("view", query.view);
  if (query.q.trim()) params.set("q", query.q.trim());
  for (const role of query.role) params.append("role", role);
  const sort = sortParam(query.sort);
  if (sort && sort !== sortParam(DEFAULT_PERSON_QUERY.sort)) params.set("sort", sort);
  if (query.page > 1) params.set("page", String(query.page));
  if (query.pageSize !== 25) params.set("pageSize", String(query.pageSize));
  return params;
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

export interface MatterQuery {
  view: MatterView;
  q: string;
  /** Lead attorneys, by user id. */
  lead: string[];
  practice: string[];
  status: MatterStatus[];
  /** One or two keys; the second breaks ties in the first. */
  sort: SortSpec<MatterSortKey>[];
  page: number;
  pageSize: PageSize;
  layout: MatterLayout;
  /** The pipeline the board shows, by id; null for the intake pipeline. */
  pipeline: string | null;
}

export const MATTER_VIEWS: readonly MatterView[] = ["all", "mine", "intake", "stalled"];
export const MATTER_STATUSES: readonly MatterStatus[] = ["intake", "open", "closed"];
export const MATTER_SORT_KEYS: readonly MatterSortKey[] = ["number", "name", "client", "opened", "last_activity"];
export const MATTER_LAYOUTS: readonly MatterLayout[] = ["table", "board"];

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
  };
}

export function matterQueryToParams(query: MatterQuery): URLSearchParams {
  const params = new URLSearchParams();
  if (query.view !== "all") params.set("view", query.view);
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
  return params;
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
