import "server-only";
import type { HubspotKind, HubspotProperty, HubspotRecord, HubspotStage } from "@spector/core";
import { z } from "zod";

/**
 * Reads a member's HubSpot: what it has, and its companies and contacts. Read-only; the key comes from WorkOS for each
 * request (`accessToken`) and is never stored, logged or sent to the browser.
 */
export interface HubspotDeps {
  fetch: typeof fetch;
  token: string;
  wait?: (ms: number) => Promise<void>;
}

const API = "https://api.hubapi.com";
const TIMEOUT_MS = 20_000;
const PAGE = 100;
/** How many times a request is sent again when HubSpot says to slow down. */
const TRIES = 4;
/** What a page's address may ask for at once; the rest is asked for beside it. */
const MAX_QUERY = 4000;
const STAGE = "lifecyclestage";
/** Where HubSpot opens an account: app.hubspot.com, or app-eu1 and the like. */
export const HUBSPOT_HOST = /^app(-[a-z0-9]+)?\.hubspot\.com$/;

export class HubspotError extends Error {
  override name = "HubspotError";
  constructor(
    readonly step: string,
    readonly status: number,
  ) {
    super(`HubSpot answered ${status} (${step})`);
  }
}

async function call(deps: HubspotDeps, step: string, path: string, body?: unknown): Promise<unknown> {
  const wait = deps.wait ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  for (let tried = 1; ; tried++) {
    const res = await deps.fetch(`${API}${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${deps.token}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) return await res.json();
    // Too many at once, or a moment's trouble there: reading again is safe.
    if (tried >= TRIES || (res.status !== 429 && res.status < 500)) throw new HubspotError(step, res.status);
    await wait(1000 * tried);
  }
}

const Property = z.object({
  name: z.string().min(1),
  label: z.string().nullish(),
  type: z.string(),
  fieldType: z.string().nullish(),
  options: z.array(z.object({ label: z.string().nullish(), value: z.string(), hidden: z.boolean().nullish() })).nullish(),
  hubspotDefined: z.boolean().nullish(),
  calculated: z.boolean().nullish(),
  hidden: z.boolean().nullish(),
  archived: z.boolean().nullish(),
  showCurrencySymbol: z.boolean().nullish(),
  modificationMetadata: z.object({ readOnlyValue: z.boolean().nullish() }).nullish(),
});
const Properties = z.object({ results: z.array(Property) });
const Values = z.object({ id: z.string(), properties: z.record(z.string(), z.string().nullable()) });
const Paging = z.object({ next: z.object({ after: z.string() }).nullish() }).nullish();
const Page = z.object({ results: z.array(Values), paging: Paging });
const Found = z.object({ total: z.number(), results: z.array(z.object({ id: z.string() })), paging: Paging });

const recordOf = ({ id, properties }: z.infer<typeof Values>): HubspotRecord => ({
  id,
  values: Object.fromEntries(Object.entries(properties).filter((e): e is [string, string] => Boolean(e[1]?.trim()))),
});

export async function readProperties(deps: HubspotDeps, kind: HubspotKind): Promise<HubspotProperty[]> {
  const { results } = Properties.parse(await call(deps, "properties", `/crm/v3/properties/${kind}`));
  return results
    .filter((p) => !p.archived && !p.hidden)
    .map((p) => ({
      name: p.name,
      label: p.label || p.name,
      type: p.type,
      fieldType: p.fieldType ?? "",
      options: (p.options ?? []).map((o) => ({ value: o.value, label: o.label || o.value, hidden: Boolean(o.hidden) })),
      own: p.hubspotDefined !== true,
      calculated: Boolean(p.calculated),
      readOnly: Boolean(p.modificationMetadata?.readOnlyValue),
      money: Boolean(p.showCurrencySymbol),
    }));
}

const search = async (deps: HubspotDeps, kind: HubspotKind, body: object) => Found.parse(await call(deps, "search", `/crm/v3/objects/${kind}/search`, { properties: ["hs_object_id"], ...body }));

/** Up to 100 records by their ids. One that's gone from HubSpot isn't among them. */
const readSome = async (deps: HubspotDeps, kind: HubspotKind, properties: readonly string[], ids: readonly string[]): Promise<HubspotRecord[]> =>
  z
    .object({ results: z.array(Values) })
    .parse(await call(deps, "read some", `/crm/v3/objects/${kind}/batch/read`, { properties, inputs: ids.map((id) => ({ id })) }))
    .results.map(recordOf);

/** What HubSpot has of a kind. */
export interface HubspotLook {
  total: number;
  properties: HubspotProperty[];
  /** Its lifecycle stages that have records in them, in HubSpot's order, and those with none last. */
  stages: HubspotStage[];
  /** The newest records, at most 100, with everything they hold: enough to say what each property is used for. */
  looked: HubspotRecord[];
}

export async function lookAt(deps: HubspotDeps, kind: HubspotKind): Promise<HubspotLook> {
  const [properties, newest] = await Promise.all([
    readProperties(deps, kind),
    search(deps, kind, { limit: PAGE, sorts: [{ propertyName: "createdate", direction: "DESCENDING" }] }),
  ]);
  const names = properties.map((p) => p.name);
  const looked = newest.results.length ? await readSome(deps, kind, names, newest.results.map((r) => r.id)) : [];
  // One at a time: HubSpot takes five searches a second from an account, and the other kind is asking too.
  const stages: HubspotStage[] = [];
  for (const { value, label } of properties.find((p) => p.name === STAGE)?.options ?? []) {
    const { total } = await search(deps, kind, { limit: 1, filterGroups: [{ filters: [{ propertyName: STAGE, operator: "EQ", value }] }] });
    if (total) stages.push({ value, label, count: total });
  }
  const none = newest.total - stages.reduce((n, s) => n + s.count, 0);
  if (none > 0) stages.push({ value: "", label: "No stage", count: none });
  return { total: newest.total, properties, stages, looked };
}

/** The HubSpot account that's connected: a record's id is only that account's, and its page is at that account's address. */
export interface HubspotAccount {
  id: string;
  host: string;
}
const Account = z.object({ portalId: z.number().int().positive(), uiDomain: z.string().nullish() });

/** Null when HubSpot won't say: records still come in, matched by name, email and phone alone. */
export async function readAccount(deps: HubspotDeps): Promise<HubspotAccount | null> {
  try {
    const { portalId, uiDomain } = Account.parse(await call(deps, "account", "/account-info/v3/details"));
    return { id: String(portalId), host: uiDomain && HUBSPOT_HOST.test(uiDomain) ? uiDomain : "app.hubspot.com" };
  } catch (err) {
    if (!(err instanceof z.ZodError) && !(err instanceof HubspotError && (err.status === 403 || err.status === 404))) throw err;
    console.error("[spector] HubSpot didn't say which account is connected", err.name, err instanceof HubspotError ? err.status : "");
    return null;
  }
}

/** Lists of names that each fit in a page's address. */
function inQueries(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of names.map(encodeURIComponent)) {
    const last = out.at(-1);
    if (last !== undefined && last.length + name.length + 3 <= MAX_QUERY) out[out.length - 1] = `${last}%2C${name}`;
    else out.push(name);
  }
  return out;
}

/** Up to `pages` pages of a kind's records, with these properties, from where the last call stopped. */
export async function readRecords(deps: HubspotDeps, kind: HubspotKind, properties: readonly string[], after: string | null, pages: number): Promise<{ records: HubspotRecord[]; next: string | null }> {
  const records: HubspotRecord[] = [];
  let at = after;
  for (let i = 0; i < pages; i++) {
    const from = at ? `&after=${encodeURIComponent(at)}` : "";
    const parts = await Promise.all(
      inQueries(properties).map(async (q) => Page.parse(await call(deps, "read", `/crm/v3/objects/${kind}?limit=${PAGE}&archived=false&properties=${q}${from}`))),
    );
    const rest = parts.slice(1).map((p) => new Map(p.results.map((r) => [r.id, r.properties])));
    for (const r of parts[0]?.results ?? []) records.push(recordOf({ id: r.id, properties: Object.assign({}, r.properties, ...rest.map((m) => m.get(r.id) ?? {})) }));
    at = parts[0]?.paging?.next?.after ?? null;
    if (!at) break;
  }
  return { records, next: at };
}

/** The most pages of new records that are counted: 1,000. */
const NEW_PAGES = 5;

/** Those made in HubSpot since a moment, in these stages ("" is no stage), and whether there are more than are listed. */
export async function readNew(deps: HubspotDeps, kind: HubspotKind, stages: readonly string[], since: Date): Promise<{ ids: string[]; more: boolean }> {
  const made = { propertyName: "createdate", operator: "GTE", value: String(since.getTime()) };
  const named = stages.filter(Boolean);
  const filterGroups = [
    ...(named.length ? [{ filters: [made, { propertyName: STAGE, operator: "IN", values: named }] }] : []),
    ...(stages.includes("") ? [{ filters: [made, { propertyName: STAGE, operator: "NOT_HAS_PROPERTY" }] }] : []),
  ];
  const ids = new Set<string>();
  let after: string | undefined;
  for (let i = 0; filterGroups.length && i < NEW_PAGES; i++) {
    const page = await search(deps, kind, { limit: SEARCH_PAGE, filterGroups, sorts: [{ propertyName: "createdate", direction: "DESCENDING" }], ...(after ? { after } : {}) });
    for (const r of page.results) ids.add(r.id);
    after = page.paging?.next?.after;
    if (!after) break;
  }
  return { ids: [...ids], more: after !== undefined };
}

/** When a record last changed, which HubSpot calls something else on each kind. */
const CHANGED = { companies: "hs_lastmodifieddate", contacts: "lastmodifieddate" } as const;
/** The most a search finds at a time, and in all. */
const SEARCH_PAGE = 200;
const SEARCH_MOST = 10_000;

/**
 * Those of these records that may have changed since a moment, with these properties. HubSpot is asked for whatever has
 * changed there, and only for ours of those; or for all of ours, when that takes fewer requests or it can't list them all.
 */
export async function readChanged(deps: HubspotDeps, kind: HubspotKind, properties: readonly string[], ids: readonly string[], since: Date): Promise<HubspotRecord[]> {
  if (!ids.length) return [];
  // The newest first: one that changes while this reads goes to the front, so none after it is passed over.
  const changed = (after?: string) =>
    search(deps, kind, {
      limit: SEARCH_PAGE,
      filterGroups: [{ filters: [{ propertyName: CHANGED[kind], operator: "GTE", value: String(since.getTime()) }] }],
      sorts: [{ propertyName: CHANGED[kind], direction: "DESCENDING" }],
      ...(after ? { after } : {}),
    });
  let page = await changed();
  let wanted: readonly string[] = ids;
  if (page.total <= SEARCH_MOST && page.total / SEARCH_PAGE <= ids.length / PAGE + 1) {
    const found = new Set(page.results.map((r) => r.id));
    for (let after = page.paging?.next?.after; after; after = page.paging?.next?.after) {
      page = await changed(after);
      for (const r of page.results) found.add(r.id);
    }
    wanted = ids.filter((id) => found.has(id));
  }
  const records: HubspotRecord[] = [];
  for (let i = 0; i < wanted.length; i += PAGE) records.push(...(await readSome(deps, kind, properties, wanted.slice(i, i + PAGE))));
  return records;
}
