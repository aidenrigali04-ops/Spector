import { describe, expect, it } from "vitest";
import { MemoryCache } from "./cache";
import {
  findCitingOpinions,
  findNegativeTreatment,
  getClOpinionText,
  lookupCitations,
  searchCaseByName,
} from "./courtlistener";
import type { SourceDeps } from "./http";

const API = "https://www.courtlistener.com/api/rest/v4";
const LOOKUP_URL = `${API}/citation-lookup/`;
const T0 = Date.parse("2026-12-04T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** One clock for the source and its cache; `advance` moves both. */
function setup(
  handler: (url: string) => Response,
  extra: Partial<SourceDeps> = { rememberRateLimits: true },
) {
  let t = T0;
  const urls: string[] = [];
  const deps: SourceDeps = {
    fetch: (async (input: string | URL | Request) => {
      urls.push(String(input));
      return handler(String(input));
    }) as typeof fetch,
    cache: new MemoryCache({ now: () => t }),
    courtListenerToken: "test-token",
    now: () => new Date(t),
    ...extra,
  };
  return { deps, urls, advance: (ms: number) => (t += ms) };
}

const SEARCH_HIT = {
  results: [
    { cluster_id: 7, caseName: "Roe v. Wade", court_id: "scotus", citation: ["410 U.S. 113"] },
  ],
};
const throttled = (until: number) => json({ wait_until: new Date(until).toISOString() }, 429);

describe("searchCaseByName is cached", () => {
  it("a repeat search makes no request and returns the same clusters", async () => {
    const { deps, urls } = setup(() => json(SEARCH_HIT));
    const first = await searchCaseByName(
      { caseName: "Roe v. Wade", courtId: "scotus", year: "1973" },
      deps,
    );
    const second = await searchCaseByName(
      { caseName: "Roe v. Wade", courtId: "scotus", year: "1973" },
      deps,
    );
    expect(second).toEqual(first);
    expect(first.ok && first.value[0]?.id).toBe(7);
    expect(urls).toHaveLength(1);
  });

  it("the key covers the name, the court and the year", async () => {
    const { deps, urls } = setup(() => json(SEARCH_HIT));
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    await searchCaseByName({ caseName: "Roe v. Wade", courtId: "scotus" }, deps);
    await searchCaseByName({ caseName: "Roe v. Wade", courtId: "scotus", year: "1973" }, deps);
    await searchCaseByName({ caseName: "Roe v. Wade", courtId: "scotus", year: "1974" }, deps);
    await searchCaseByName({ caseName: "Doe v. Bolton", courtId: "scotus", year: "1973" }, deps);
    expect(urls).toHaveLength(5);
  });

  it("keeps results for 7 days and an empty list for 1 day", async () => {
    const { deps, urls, advance } = setup((url) =>
      url.includes("Nobody") ? json({ results: [] }) : json(SEARCH_HIT),
    );
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    await searchCaseByName({ caseName: "Nobody v. Nothing" }, deps);
    advance(DAY - 1000);
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    await searchCaseByName({ caseName: "Nobody v. Nothing" }, deps);
    expect(urls).toHaveLength(2);
    advance(2000);
    await searchCaseByName({ caseName: "Nobody v. Nothing" }, deps);
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    expect(urls).toHaveLength(3);
    advance(6 * DAY);
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    expect(urls).toHaveLength(4);
  });

  it("a failed search is not cached", async () => {
    let status = 500;
    const { deps, urls } = setup(() => (status === 200 ? json(SEARCH_HIT) : json({}, status)));
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(false);
    status = 200;
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });
});

describe("findNegativeTreatment is cached for one day", () => {
  const handler = (url: string) =>
    url.includes("/clusters/7/")
      ? json({ sub_opinions: [`${API}/opinions/70/`] })
      : json({
          results: [
            {
              cluster_id: 9,
              caseName: "Later v. Case",
              citation: ["1 U.S. 1"],
              opinions: [{ snippet: "<mark>overruled</mark>" }],
            },
          ],
        });

  it("a repeat check makes no request; after 24 hours the search is asked again", async () => {
    const { deps, urls, advance } = setup(handler);
    const first = await findNegativeTreatment(7, deps);
    expect(first.ok && first.value[0]?.snippet).toBe("overruled");
    expect(urls).toHaveLength(2);
    expect(await findNegativeTreatment(7, deps)).toEqual(first);
    advance(DAY - 1000);
    await findNegativeTreatment(7, deps);
    expect(urls).toHaveLength(2);
    advance(2000);
    await findNegativeTreatment(7, deps);
    expect(urls).toHaveLength(3); // the cluster's opinion ids are still cached
    expect(urls[2]).toContain("/search/");
  });
});

describe("a known CourtListener rate limit is not re-tested", () => {
  it("after a 429 the next call makes no request and returns the same retryAt; once it passes, a request is made", async () => {
    const until = T0 + 10 * 60_000;
    let throttle = true;
    const { deps, urls, advance } = setup(() => (throttle ? throttled(until) : json(SEARCH_HIT)));
    const first = await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    expect(first).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: new Date(until).toISOString(),
    });
    const second = await searchCaseByName({ caseName: "Doe v. Bolton" }, deps);
    expect(second).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: new Date(until).toISOString(),
    });
    expect(await getClOpinionText(7, deps)).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(urls).toHaveLength(1);
    throttle = false;
    advance(10 * 60_000);
    expect((await searchCaseByName({ caseName: "Doe v. Bolton" }, deps)).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });

  it("is off unless rememberRateLimits is set: a 429 is followed by a real request on the next call", async () => {
    const { deps, urls } = setup(() => throttled(T0 + 10 * 60_000), {});
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    expect(await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).toMatchObject({
      reason: "rate_limited",
      detail: "HTTP 429",
    });
    expect(await lookupCitations("Roe v. Wade, 410 U.S. 113 (1973)", deps)).toMatchObject({
      detail: "HTTP 429",
    });
    expect(urls).toHaveLength(3);
    expect(await deps.cache.get("cl:blocked-until:api")).toBeUndefined();
  });

  it("the block is honoured and released by deps.now alone, whatever the cache's own clock says", async () => {
    let t = T0;
    let throttle = true;
    const urls: string[] = [];
    const deps: SourceDeps = {
      fetch: (async (input: string | URL | Request) => {
        urls.push(String(input));
        return throttle ? throttled(T0 + 10 * 60_000) : json(SEARCH_HIT);
      }) as typeof fetch,
      cache: new MemoryCache(), // the real clock, days after T0: its TTL is cleanup only
      courtListenerToken: "test-token",
      now: () => new Date(t),
      rememberRateLimits: true,
    };
    await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    t = T0 + 10 * 60_000 - 1;
    expect(await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).toMatchObject({
      reason: "rate_limited",
    });
    expect(urls).toHaveLength(1);
    throttle = false;
    t = T0 + 10 * 60_000;
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });

  it("the remembered wait is capped at one hour", async () => {
    let throttle = true;
    const { deps, urls, advance } = setup(() =>
      throttle ? throttled(T0 + 12 * HOUR) : json(SEARCH_HIT),
    );
    const first = await searchCaseByName({ caseName: "Roe v. Wade" }, deps);
    expect(first).toMatchObject({ retryAt: new Date(T0 + 12 * HOUR).toISOString() }); // the answer itself is unchanged
    expect(await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).toMatchObject({
      reason: "rate_limited",
      retryAt: new Date(T0 + HOUR).toISOString(),
    });
    throttle = false;
    advance(HOUR);
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });

  it("a 429 on citation lookup does not block the rest of the API", async () => {
    const { deps, urls } = setup((url) =>
      url === LOOKUP_URL ? throttled(T0 + 60_000) : json(SEARCH_HIT),
    );
    expect(await lookupCitations("Roe v. Wade, 410 U.S. 113 (1973)", deps)).toMatchObject({
      reason: "rate_limited",
    });
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    expect(await lookupCitations("Roe v. Wade, 410 U.S. 113 (1973)", deps)).toEqual({
      ok: false,
      reason: "rate_limited",
      detail: expect.any(String),
      retryAt: new Date(T0 + 60_000).toISOString(),
    });
    expect(urls).toHaveLength(2);
  });

  it("a 429 on the rest of the API does not block citation lookup", async () => {
    const { deps, urls } = setup((url) => (url === LOOKUP_URL ? json([]) : throttled(T0 + 60_000)));
    expect(await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).toMatchObject({
      reason: "rate_limited",
    });
    expect((await lookupCitations("Roe v. Wade, 410 U.S. 113 (1973)", deps)).ok).toBe(true);
    expect(urls).toHaveLength(2);
  });

  it("a blocked later chunk of a long lookup keeps the lookup contract: earlier hits, unansweredFrom and retryAt", async () => {
    let lookups = 0;
    const { deps, urls } = setup((url) => {
      if (url !== LOOKUP_URL) return json(SEARCH_HIT);
      lookups++;
      return lookups === 1 ? json([]) : throttled(T0 + 60_000);
    });
    const text = `${"word ".repeat(13_000)}\n\n${"word ".repeat(13_000)}`; // two chunks
    const first = await lookupCitations(text, deps);
    expect(first).toMatchObject({
      ok: true,
      value: { retryAt: new Date(T0 + 60_000).toISOString() },
    });
    const from = first.ok ? first.value.unansweredFrom : null;
    expect(from).toBeGreaterThan(0);
    expect(urls).toHaveLength(2);
    // Now the first chunk itself is blocked: rate_limited with the remembered retryAt, no request.
    expect(await lookupCitations(text, deps)).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: new Date(T0 + 60_000).toISOString(),
    });
    expect(urls).toHaveLength(2);
  });
});

describe("the treatment check's CourtListener requests are kept apart", () => {
  const CLUSTER = { id: 7, sub_opinions: [`${API}/opinions/70/`] };
  const routes = (url: string, throttle: boolean) =>
    url.includes("/clusters/")
      ? json(CLUSTER)
      : url.includes("/search/") && decodeURIComponent(url).includes("cites:")
        ? throttle
          ? throttled(T0 + 10 * 60_000)
          : json({ count: 0, results: [] })
        : json(SEARCH_HIT);

  it("a 429 on a treatment search blocks treatment only, never the existence and quote checks' requests", async () => {
    const { deps, urls } = setup((url) => routes(url, true));
    expect(await findCitingOpinions(7, deps, { history: false })).toMatchObject({
      ok: false,
      reason: "rate_limited",
    });
    expect(await deps.cache.get("cl:blocked-until:api")).toBeUndefined();
    expect(await deps.cache.get("cl:blocked-until:treatment")).toBe(
      new Date(T0 + 10 * 60_000).toISOString(),
    );
    const before = urls.length;
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    expect(urls.length).toBe(before + 1);
    expect(await findCitingOpinions(8, deps, { history: false })).toMatchObject({
      reason: "rate_limited",
    });
    expect(urls.length).toBe(before + 1);
  });

  it("paces itself per minute: over the minute's share, no request, a retry at the next minute, not final", async () => {
    const { deps, urls, advance } = setup((url) => routes(url, false), {
      rememberRateLimits: true,
      treatmentMinuteRequests: 2,
      treatmentHourlyRequests: 20,
    });
    const over = await findCitingOpinions(7, deps, { history: false }); // ids, search, then the 3rd waits
    expect(over).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-04T12:01:00.000Z",
    });
    expect(over).not.toHaveProperty("budget");
    expect(urls).toHaveLength(2);
    // The other checks are not paced by it, nor refused.
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    advance(60 * 1000);
    expect((await findCitingOpinions(7, deps, { history: false })).ok).toBe(true);
  });

  it("stops at its hourly share without a request, marked as the share, and starts again next hour", async () => {
    const { deps, urls, advance } = setup((url) => routes(url, false), {
      rememberRateLimits: true,
      treatmentHourlyRequests: 3,
    });
    expect((await findCitingOpinions(7, deps, { history: false })).ok).toBe(true); // ids + two searches = 3
    const over = await findCitingOpinions(8, deps, { history: false });
    expect(over).toMatchObject({
      ok: false,
      reason: "rate_limited",
      budget: true,
      retryAt: "2026-12-04T13:00:00.000Z",
    });
    expect(urls).toHaveLength(3);
    // The other checks' requests are not counted against it, nor refused by it.
    expect((await searchCaseByName({ caseName: "Roe v. Wade" }, deps)).ok).toBe(true);
    advance(HOUR);
    expect((await findCitingOpinions(8, deps, { history: false })).ok).toBe(true);
  });
});
