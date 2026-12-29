import { describe, expect, it, vi } from "vitest";
import { HubspotError, lookAt, readAccount, readChanged, readNew, readRecords, type HubspotDeps } from "./hubspot";
import { accessToken, pipesIdentity, type PipesDeps } from "./pipes";

/** HubSpot, as what it answers each request; the requests it got. */
function hubspot(answer: (at: string, body: Record<string, unknown> | null) => [number, unknown?]) {
  const calls: { at: string; auth: string | null }[] = [];
  const wait = vi.fn(async () => {});
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const at = `${init?.method} ${String(url).replace("https://api.hubapi.com/crm/v3", "")}`;
    calls.push({ at, auth: new Headers(init?.headers).get("authorization") });
    const [status, body] = answer(at, init?.body ? JSON.parse(String(init.body)) : null);
    return new Response(JSON.stringify(body ?? {}), { status });
  });
  return { deps: { fetch: fetch as unknown as typeof globalThis.fetch, token: "their-key", wait } satisfies HubspotDeps, calls, wait };
}

describe("what HubSpot has", () => {
  const stage = { name: "lifecyclestage", label: "Lifecycle Stage", type: "enumeration", fieldType: "radio", hubspotDefined: true, options: [{ label: "Lead", value: "lead" }, { label: "Customer", value: "customer" }, { label: "Opportunity", value: "opportunity" }] };
  const totals: Record<string, number> = { lead: 7, customer: 4, opportunity: 0 };
  const { deps, calls } = hubspot((at, body) => {
    if (at === "GET /properties/companies") {
      return [200, { results: [
        stage,
        { name: "fleet_size", label: "Fleet size", type: "number", fieldType: "number", hubspotDefined: false },
        { name: "annualrevenue", label: "", type: "number", fieldType: "number", hubspotDefined: true, showCurrencySymbol: true, modificationMetadata: { readOnlyValue: false } },
        { name: "hs_secret", label: "Secret", type: "string", fieldType: "text", hidden: true },
      ] }];
    }
    if (at === "POST /objects/companies/search") {
      const filter = (body as { filterGroups?: { filters: { value: string }[] }[] }).filterGroups?.[0]?.filters[0]?.value;
      return [200, filter ? { total: totals[filter], results: [] } : { total: 13, results: [{ id: "71" }] }];
    }
    if (at === "POST /objects/companies/batch/read") return [200, { results: [{ id: "71", properties: { fleet_size: "4", annualrevenue: null, lifecyclestage: " " } }] }];
    return [404];
  });

  it("is counted by stage, with its properties and what the newest hold", async () => {
    const look = await lookAt(deps, "companies");
    expect(look.total).toBe(13);
    expect(look.stages).toEqual([
      { value: "lead", label: "Lead", count: 7 },
      { value: "customer", label: "Customer", count: 4 },
      { value: "", label: "No stage", count: 2 },
    ]);
    expect(look.properties.map((p) => [p.name, p.label, p.own, p.money])).toEqual([
      ["lifecyclestage", "Lifecycle Stage", false, false],
      ["fleet_size", "Fleet size", true, false],
      ["annualrevenue", "annualrevenue", false, true],
    ]);
    // Empty values aren't values.
    expect(look.looked).toEqual([{ id: "71", values: { fleet_size: "4" } }]);
    expect(new Set(calls.map((c) => c.auth))).toEqual(new Set(["Bearer their-key"]));
  });
});

describe("reading the records", () => {
  it("goes on from page to page, as many as asked, and says where it stopped", async () => {
    const page = (id: string, after?: string) => ({ results: [{ id, properties: { name: `Co ${id}` } }], ...(after ? { paging: { next: { after } } } : {}) });
    const { deps, calls } = hubspot((at) => [200, at.includes("after=b") ? page("3") : at.includes("after=a") ? page("2", "b") : page("1", "a")]);
    const first = await readRecords(deps, "companies", ["name"], null, 2);
    expect([first.records.map((r) => r.id), first.next]).toEqual([["1", "2"], "b"]);
    expect(await readRecords(deps, "companies", ["name"], "b", 2)).toEqual({ records: [{ id: "3", values: { name: "Co 3" } }], next: null });
    expect(calls).toHaveLength(3);
  });

  it("asks for many properties in several goes, and puts each record together", async () => {
    const names = Array.from({ length: 200 }, (_, i) => `a_property_with_quite_a_long_name_${i}`);
    const { deps, calls } = hubspot((at) => {
      const asked = decodeURIComponent(/properties=([^&]*)/.exec(at)![1]!).split(",");
      return [200, { results: [{ id: "1", properties: Object.fromEntries(asked.map((n) => [n, "x"])) }] }];
    });
    const { records } = await readRecords(deps, "contacts", names, null, 5);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.every((c) => c.at.length < 4200)).toBe(true);
    expect(Object.keys(records[0]!.values)).toHaveLength(200);
  });

  it("waits and asks again when HubSpot says to slow down, and gives up on a refusal", async () => {
    let n = 0;
    const slow = hubspot(() => (++n < 3 ? [429] : [200, { results: [] }]));
    expect(await readRecords(slow.deps, "companies", ["name"], null, 1)).toEqual({ records: [], next: null });
    expect(slow.wait).toHaveBeenCalledTimes(2);
    const no = hubspot(() => [403]);
    await expect(readRecords(no.deps, "companies", ["name"], null, 1)).rejects.toEqual(new HubspotError("read", 403));
    expect(no.calls).toHaveLength(1);
    const down = hubspot(() => [502]);
    await expect(readRecords(down.deps, "companies", ["name"], null, 1)).rejects.toThrow("HubSpot answered 502");
    expect(down.calls).toHaveLength(4);
  });
});

describe("what has changed there", () => {
  const since = new Date("2026-12-29T12:00:00Z");
  /** HubSpot with this many changed records, c1 to cN; what each request asked for. */
  const changed = (total: number) => {
    const asked: string[] = [];
    const { deps } = hubspot((at, body) => {
      const { limit, after, inputs, filterGroups, sorts } = body as { limit: number; after?: string; inputs?: { id: string }[]; filterGroups?: { filters: object[] }[]; sorts?: object[] };
      if (at.endsWith("/batch/read")) {
        asked.push(`read ${inputs!.length}`);
        return [207, { results: inputs!.filter((i) => i.id !== "gone").map(({ id }) => ({ id, properties: { phone: `p-${id}` } })) }];
      }
      const from = Number(after ?? 0);
      asked.push(`search ${from} ${JSON.stringify(filterGroups![0]!.filters[0])} ${JSON.stringify(sorts![0])}`);
      const results = Array.from({ length: Math.min(limit, total - from) }, (_, i) => ({ id: `c${from + i + 1}` }));
      return [200, { total, results, ...(from + limit < total ? { paging: { next: { after: String(from + limit) } } } : {}) }];
    });
    return { deps, asked };
  };
  const ours = (n: number) => Array.from({ length: n }, (_, i) => `c${i + 1}`);

  it("is asked for by when it changed, and read only for the records that are ours", async () => {
    const { deps, asked } = changed(250);
    const got = await readChanged(deps, "contacts", ["phone"], ["c3", "c240", "elsewhere", ...ours(200).slice(3).map((c) => `x${c}`)], since);
    expect(got).toEqual([{ id: "c3", values: { phone: "p-c3" } }, { id: "c240", values: { phone: "p-c240" } }]);
    const by = `{"propertyName":"lastmodifieddate","operator":"GTE","value":"${since.getTime()}"} {"propertyName":"lastmodifieddate","direction":"DESCENDING"}`;
    expect(asked).toEqual([`search 0 ${by}`, `search 200 ${by}`, "read 2"]);
    const companies = changed(0);
    expect(await readChanged(companies.deps, "companies", ["phone"], ours(3), since)).toEqual([]);
    expect(companies.asked).toEqual([expect.stringContaining('"hs_lastmodifieddate"')]);
  });

  it("is read from all of ours when that's quicker, or when there's more than HubSpot lists", async () => {
    const busy = changed(5_000);
    expect((await readChanged(busy.deps, "contacts", ["phone"], [...ours(2), "gone"], since)).map((r) => r.id)).toEqual(["c1", "c2"]);
    expect(busy.asked.slice(1)).toEqual(["read 3"]);
    const most = changed(10_001);
    expect(await readChanged(most.deps, "contacts", ["phone"], ours(12_000), since)).toHaveLength(12_000);
    expect(most.asked.filter((a) => a.startsWith("search"))).toHaveLength(1);
  });

  it("asks nothing when none of ours came from there", async () => {
    const { deps, asked } = changed(9);
    expect(await readChanged(deps, "contacts", ["phone"], [], since)).toEqual([]);
    expect(asked).toEqual([]);
  });
});

describe("what's new there", () => {
  const since = new Date("2026-12-29T12:00:00Z");
  const made = (total: number) => {
    const asked: { filters: object[] }[][] = [];
    const { deps } = hubspot((_, body) => {
      const { limit, after, filterGroups } = body as { limit: number; after?: string; filterGroups: { filters: object[] }[] };
      asked.push(filterGroups);
      const from = Number(after ?? 0);
      const results = Array.from({ length: Math.min(limit, total - from) }, (_, i) => ({ id: `n${from + i}` }));
      return [200, { total, results, ...(from + limit < total ? { paging: { next: { after: String(from + limit) } } } : {}) }];
    });
    return { deps, asked };
  };

  it("is what was made there since, in the stages they bring in", async () => {
    const two = made(250);
    const got = await readNew(two.deps, "companies", ["customer", "lead", ""], since);
    expect([got.ids.length, got.more, two.asked.length]).toEqual([250, false, 2]);
    const from = { propertyName: "createdate", operator: "GTE", value: String(since.getTime()) };
    expect(two.asked[0]).toEqual([
      { filters: [from, { propertyName: "lifecyclestage", operator: "IN", values: ["customer", "lead"] }] },
      { filters: [from, { propertyName: "lifecyclestage", operator: "NOT_HAS_PROPERTY" }] },
    ]);
    const one = made(0);
    expect(await readNew(one.deps, "contacts", ["lead"], since)).toEqual({ ids: [], more: false });
    expect(one.asked[0]).toHaveLength(1);
  });

  it("stops counting at a thousand, and asks nothing with no stage chosen", async () => {
    const many = made(4_000);
    const got = await readNew(many.deps, "contacts", ["lead"], since);
    expect([got.ids.length, got.more, many.asked.length]).toEqual([1_000, true, 5]);
    const exact = made(1_000);
    expect(await readNew(exact.deps, "contacts", ["lead"], since)).toMatchObject({ more: false });
    const none = made(9);
    expect(await readNew(none.deps, "contacts", [], since)).toEqual({ ids: [], more: false });
    expect(none.asked).toEqual([]);
  });
});

describe("the key to read with", () => {
  const dana = { userId: "11111111-1111-4111-8111-111111111111", firmId: "22222222-2222-4222-8222-222222222222" };
  const ask = (user: [number, unknown?], key?: [number, unknown?]) => {
    const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const mine = String(url).endsWith(pipesIdentity(dana).externalId);
      if (!mine) expect([init?.method, String(url), init?.body]).toEqual(["POST", "https://api.workos.com/data-integrations/hubspot/token", '{"user_id":"user_1"}']);
      const [status, body] = mine ? user : key!;
      return new Response(JSON.stringify(body ?? {}), { status });
    });
    return accessToken({ fetch: fetch as unknown as typeof globalThis.fetch, apiKey: "sk_test" } satisfies PipesDeps, dana, "hubspot");
  };
  const met: [number, unknown] = [200, { id: "user_1" }];

  it("is the member's own, or why there is none", async () => {
    expect(await ask(met, [200, { active: true, access_token: { access_token: "k", missing_scopes: [] } }])).toEqual({ token: "k" });
    expect(await ask([404])).toEqual({ token: null, why: "not_connected" });
    expect(await ask(met, [200, { active: false, error: "not_installed" }])).toEqual({ token: null, why: "not_connected" });
    expect(await ask(met, [200, { active: false, error: "needs_reauthorization" }])).toEqual({ token: null, why: "expired" });
    // Connected before Spector asked for all it reads now.
    expect(await ask(met, [200, { active: true, access_token: { access_token: "k", missing_scopes: ["crm.objects.contacts.read"] } }])).toEqual({ token: null, why: "expired" });
  });
});

describe("whose HubSpot it is", () => {
  const at = "GET https://api.hubapi.com/account-info/v3/details";
  const asked = (status: number, body?: unknown) => readAccount(hubspot((path) => (path === at ? [status, body] : [500])).deps);

  it("is its account's id, and where it's opened", async () => {
    expect(await asked(200, { portalId: 248575020, uiDomain: "app-eu1.hubspot.com" })).toEqual({ id: "248575020", host: "app-eu1.hubspot.com" });
    expect(await asked(200, { portalId: 5, uiDomain: "hubspot.example" })).toEqual({ id: "5", host: "app.hubspot.com" });
  });

  it("isn't needed to bring records in, but a connection HubSpot stopped accepting is said", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect([await asked(403), await asked(200, {})]).toEqual([null, null]);
    await expect(asked(401)).rejects.toBeInstanceOf(HubspotError);
  });
});
