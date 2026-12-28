import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  courtInfo,
  findCitingOpinions,
  findNegativeTreatment,
  MAX_CITING_OPINIONS,
  getClOpinionText,
  lookupCitations,
  MemoryCache,
  resolveClusterCourt,
  searchCaseByName,
  searchOpinions,
  courtsForState,
  type SourceDeps,
} from "../src/index";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/courtlistener/${name}`, import.meta.url), "utf8");

const API = "https://www.courtlistener.com/api/rest/v4";
const LOOKUP_URL = `${API}/citation-lookup/`;
const NOW = new Date("2026-12-04T12:00:00Z");

interface Call {
  url: string;
  init?: RequestInit;
}

function makeDeps(
  handler: (call: Call) => Response | undefined,
  overrides: Partial<SourceDeps> = {},
): SourceDeps & { calls: Call[] } {
  const calls: Call[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(input), init };
    calls.push(call);
    return handler(call) ?? new Response("not found", { status: 404 });
  }) as typeof fetch;
  return {
    fetch: fakeFetch,
    cache: new MemoryCache(),
    courtListenerToken: "test-token",
    now: () => NOW,
    calls,
    ...overrides,
  };
}

const json = (body: string | object, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

const bodyText = (call: Call) => new URLSearchParams(String(call.init?.body)).get("text");

describe("lookupCitations", () => {
  const brief = fixture("lookup-brief.txt");

  it("maps found and not-found citations and keeps their offsets", async () => {
    const deps = makeDeps(() => json(fixture("lookup-brief.json")));
    const res = await lookupCitations(brief, deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.hits).toHaveLength(2);

    const [brown, fake] = res.value.hits;
    expect(brown).toMatchObject({
      citation: "347 U.S. 483",
      normalized: ["347 U.S. 483"],
      status: 200,
    });
    expect(brief.slice(brown!.start, brown!.end)).toBe("347 U.S. 483");
    expect(brown!.clusters).toHaveLength(1);
    expect(brown!.clusters[0]).toMatchObject({
      id: 105221,
      caseName: "Brown v. Board of Education",
      dateFiled: "1954-05-17",
      absoluteUrl: "/opinion/105221/brown-v-board-of-education/",
      docketId: 84657,
    });
    expect(brown!.clusters[0]!.citations).toEqual(
      expect.arrayContaining(["347 U.S. 483", "74 S. Ct. 686", "98 L. Ed. 873"]),
    );

    expect(fake).toMatchObject({ citation: "925 F.3d 1339", status: 404, clusters: [] });
    expect(brief.slice(fake!.start, fake!.end)).toBe("925 F.3d 1339");
  });

  it("posts the text with the token", async () => {
    const deps = makeDeps(() => json("[]"));
    await lookupCitations(brief, deps);
    expect(deps.calls).toHaveLength(1);
    const call = deps.calls[0]!;
    expect(call.url).toBe(LOOKUP_URL);
    expect(call.init?.method).toBe("POST");
    expect(new Headers(call.init?.headers).get("authorization")).toBe("Token test-token");
    expect(bodyText(call)).toBe(brief);
  });

  it("maps a citation whose reporter CourtListener does not know to status 400", async () => {
    const deps = makeDeps(() => json(fixture("lookup-unknown-reporter.json")));
    const res = await lookupCitations("12 Zzyx. 345", deps);
    expect(res.ok && res.value.hits[0]).toMatchObject({
      citation: "12 Zzyx. 345",
      status: 400,
      clusters: [],
    });
  });

  it("keeps every cluster of an ambiguous citation (status 300)", async () => {
    const cluster = (id: number) => ({
      id,
      case_name: `Case ${id}`,
      date_filed: "1999-01-01",
      absolute_url: `/opinion/${id}/x/`,
      docket_id: id + 1000,
      citations: [{ volume: "10", reporter: "F.3d", page: "5", type: 1 }],
    });
    const deps = makeDeps(() =>
      json([
        {
          citation: "10 F.3d 5",
          normalized_citations: ["10 F.3d 5"],
          start_index: 0,
          end_index: 9,
          status: 300,
          error_message: "",
          clusters: [cluster(1), cluster(2)],
        },
      ]),
    );
    const res = await lookupCitations("10 F.3d 5", deps);
    expect(res.ok && res.value.hits[0]!.status).toBe(300);
    expect(res.ok && res.value.hits[0]!.clusters.map((c) => c.id)).toEqual([1, 2]);
    expect(res.ok && res.value.hits[0]!.clusters[0]!.citations).toEqual(["10 F.3d 5"]);
  });

  it("splits text over 64,000 characters into two requests and rebases offsets", async () => {
    const filler = "lorem ipsum dolor sit amet ".repeat(2600); // about 70,000 characters
    const text = `Start 347 U.S. 483 ${filler}end 410 U.S. 113 done`;
    expect(text.length).toBeGreaterThan(64_000);

    const deps = makeDeps((call) => {
      const chunk = bodyText(call) ?? "";
      const hits = [...chunk.matchAll(/\d+ U\.S\. \d+/g)].map((m) => ({
        citation: m[0],
        normalized_citations: [m[0]],
        start_index: m.index,
        end_index: m.index! + m[0].length,
        status: 404,
        error_message: "",
        clusters: [],
      }));
      return json(hits);
    });
    const res = await lookupCitations(text, deps);
    expect(deps.calls).toHaveLength(2);
    const chunks = deps.calls.map(bodyText);
    for (const c of chunks) expect(c!.length).toBeLessThanOrEqual(64_000);
    expect(chunks.join("")).toBe(text);

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.hits.map((h) => h.citation)).toEqual(["347 U.S. 483", "410 U.S. 113"]);
    for (const hit of res.value.hits) expect(text.slice(hit.start, hit.end)).toBe(hit.citation);
  });

  it("does not split a word when it chunks", async () => {
    const text = "word ".repeat(20_000); // 100,000 characters
    const deps = makeDeps(() => json("[]"));
    await lookupCitations(text, deps);
    expect(deps.calls.length).toBe(2);
    const chunks = deps.calls.map((c) => bodyText(c)!);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(64_000);
    expect(chunks[0]!.endsWith(" ") || chunks[1]!.startsWith(" ")).toBe(true);
  });

  it("HTTP 429 is rate_limited and carries wait_until as retryAt (the recorded live response)", async () => {
    const deps = makeDeps(() => json(fixture("lookup-throttled.json"), 429));
    const res = await lookupCitations(brief, deps);
    expect(res).toEqual({
      ok: false,
      reason: "rate_limited",
      detail: "HTTP 429",
      retryAt: "2026-12-05T00:52:18.405Z",
    });
  });

  it("also reads the documented spelling wait_util", async () => {
    const deps = makeDeps(() => json({ wait_util: "2026-12-04T12:09:00Z" }, 429));
    const res = await lookupCitations(brief, deps);
    expect(res).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-04T12:09:00.000Z",
    });
  });

  it("a 429 without a usable body falls back to Retry-After", async () => {
    const deps = makeDeps(
      () => new Response("slow down", { status: 429, headers: { "retry-after": "30" } }),
    );
    const res = await lookupCitations(brief, deps);
    expect(res).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-04T12:00:30.000Z",
    });
  });

  it("returns not_configured without calling CourtListener when there is no token", async () => {
    const deps = makeDeps(() => json("[]"), { courtListenerToken: undefined });
    const res = await lookupCitations(brief, deps);
    expect(res).toMatchObject({ ok: false, reason: "not_configured" });
    expect(deps.calls).toHaveLength(0);
  });

  it("a server error is unavailable, never not_found", async () => {
    const deps = makeDeps(() => new Response("boom", { status: 503 }));
    const res = await lookupCitations(brief, deps);
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("an unexpected response shape is unavailable", async () => {
    const deps = makeDeps(() => json({ hello: "world" }));
    const res = await lookupCitations(brief, deps);
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("an empty text needs no request", async () => {
    const deps = makeDeps(() => json("[]"));
    expect(await lookupCitations("   ", deps)).toEqual({
      ok: true,
      value: { hits: [], unansweredFrom: null, retryAt: null },
    });
    expect(deps.calls).toHaveLength(0);
  });

  it("a complete lookup has no unanswered tail", async () => {
    const deps = makeDeps(() => json(fixture("lookup-brief.json")));
    const res = await lookupCitations(brief, deps);
    expect(res.ok && res.value.unansweredFrom).toBeNull();
    expect(res.ok && res.value.retryAt).toBeNull();
  });

  it("a throttled later chunk keeps the earlier hits and says where answers stop", async () => {
    const filler = "lorem ipsum dolor sit amet ".repeat(2600); // about 70,000 characters
    const text = `Start 347 U.S. 483 ${filler}end 410 U.S. 113 done`;
    const deps = makeDeps((call) => {
      const chunk = bodyText(call) ?? "";
      if (!chunk.includes("347 U.S. 483")) return json(fixture("lookup-throttled.json"), 429);
      const m = /\d+ U\.S\. \d+/.exec(chunk)!;
      return json([
        {
          citation: m[0],
          normalized_citations: [m[0]],
          start_index: m.index,
          end_index: m.index + m[0].length,
          status: 404,
          error_message: "",
          clusters: [],
        },
      ]);
    });
    const res = await lookupCitations(text, deps);
    expect(deps.calls).toHaveLength(2);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.hits.map((h) => h.citation)).toEqual(["347 U.S. 483"]);
    // Everything at or after this offset (including 410 U.S. 113) was never answered.
    expect(res.value.unansweredFrom).toBe(bodyText(deps.calls[0]!)!.length);
    expect(text.indexOf("410 U.S. 113")).toBeGreaterThanOrEqual(res.value.unansweredFrom!);
    expect(res.value.retryAt).toBe("2026-12-05T00:52:18.405Z");
  });

  it("a throttled first chunk is still rate_limited", async () => {
    const deps = makeDeps(() => json(fixture("lookup-throttled.json"), 429));
    const res = await lookupCitations("word ".repeat(20_000), deps);
    expect(res).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-05T00:52:18.405Z",
    });
    expect(deps.calls).toHaveLength(1);
  });

  it("a non-429 failure in a later chunk fails the whole lookup", async () => {
    let n = 0;
    const deps = makeDeps(() => (++n === 1 ? json("[]") : new Response("boom", { status: 503 })));
    const res = await lookupCitations("word ".repeat(20_000), deps);
    expect(res).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("passes a per-citation 429 (over the 250-citation limit) through as a hit", async () => {
    const deps = makeDeps(() =>
      json([
        {
          citation: "1 U.S. 1",
          normalized_citations: [],
          start_index: 0,
          end_index: 8,
          status: 429,
          error_message: "Too many citations requested.",
          clusters: [],
        },
      ]),
    );
    const res = await lookupCitations("1 U.S. 1", deps);
    expect(res.ok && res.value.hits).toHaveLength(1);
    expect(res.ok && res.value.hits[0]).toMatchObject({
      citation: "1 U.S. 1",
      status: 429,
      clusters: [],
    });
    expect(res.ok && res.value.unansweredFrom).toBeNull();
  });
});

describe("resolveClusterCourt", () => {
  it("fills in the court from the docket and caches it", async () => {
    const deps = makeDeps((call) =>
      call.url.startsWith(`${API}/dockets/84657/`) ? json(fixture("docket-84657.json")) : undefined,
    );
    const cluster = {
      id: 105221,
      caseName: "Brown v. Board of Education",
      dateFiled: "1954-05-17",
      courtId: "",
      citations: ["347 U.S. 483"],
      absoluteUrl: "/opinion/105221/brown-v-board-of-education/",
      docketId: 84657,
    };
    const res = await resolveClusterCourt(cluster, deps);
    expect(res).toEqual({ ok: true, value: { ...cluster, courtId: "scotus" } });
    await resolveClusterCourt(cluster, deps);
    expect(deps.calls).toHaveLength(1);
  });

  it("returns the cluster untouched when it already has a court", async () => {
    const deps = makeDeps(() => undefined);
    const cluster = {
      id: 1,
      caseName: "A v. B",
      dateFiled: "2000-01-01",
      courtId: "ca9",
      citations: [],
      absoluteUrl: "/opinion/1/a-v-b/",
    };
    expect(await resolveClusterCourt(cluster, deps)).toEqual({ ok: true, value: cluster });
    expect(deps.calls).toHaveLength(0);
  });

  it("is unavailable, not a guess, when the court cannot be found", async () => {
    const deps = makeDeps(() => undefined);
    const res = await resolveClusterCourt(
      {
        id: 1,
        caseName: "A v. B",
        dateFiled: "2000-01-01",
        courtId: "",
        citations: [],
        absoluteUrl: "",
        docketId: 9,
      },
      deps,
    );
    expect(res.ok).toBe(false);
  });
});

describe("searchCaseByName", () => {
  it("searches opinions by case name, court and year and maps the clusters", async () => {
    const deps = makeDeps(() => json(fixture("search-brown.json")));
    const res = await searchCaseByName(
      { caseName: "Brown v. Board of Education", courtId: "scotus", year: "1954" },
      deps,
    );
    const url = new URL(deps.calls[0]!.url);
    expect(url.origin + url.pathname).toBe(`${API}/search/`);
    expect(url.searchParams.get("type")).toBe("o");
    const q = url.searchParams.get("q")!;
    expect(q).toContain('caseName:"Brown v. Board of Education"');
    expect(q).toContain("court_id:scotus");
    expect(q).toContain("dateFiled:[1954-01-01 TO 1954-12-31]");
    expect(new Headers(deps.calls[0]!.init?.headers).get("authorization")).toBe("Token test-token");

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const brown = res.value.find((c) => c.id === 105221)!;
    expect(brown).toMatchObject({
      caseName: "Brown v. Board of Education",
      dateFiled: "1954-05-17",
      courtId: "scotus",
      absoluteUrl: "/opinion/105221/brown-v-board-of-education/",
    });
    expect(brown.citations).toContain("347 U.S. 483");
  });

  it("an empty result is an empty list, not an error", async () => {
    const deps = makeDeps(() => json({ count: 0, next: null, previous: null, results: [] }));
    expect(await searchCaseByName({ caseName: "Nobody v. Nothing" }, deps)).toEqual({
      ok: true,
      value: [],
    });
  });

  it("escapes quotes in the case name so it cannot change the query", async () => {
    const deps = makeDeps(() => json({ count: 0, next: null, previous: null, results: [] }));
    await searchCaseByName({ caseName: 'Evil" OR court_id:scotus' }, deps);
    const q = new URL(deps.calls[0]!.url).searchParams.get("q")!;
    expect(q).toBe('caseName:"Evil\\" OR court_id:scotus"');
  });

  it("no token is not_configured", async () => {
    const deps = makeDeps(() => undefined, { courtListenerToken: undefined });
    expect(await searchCaseByName({ caseName: "A v. B" }, deps)).toMatchObject({
      ok: false,
      reason: "not_configured",
    });
  });
});

describe("getClOpinionText", () => {
  const route = (call: Call) =>
    call.url.startsWith(`${API}/opinions/?cluster=105221`)
      ? json(fixture("opinions-105221.json"))
      : undefined;

  it("returns the html_with_citations text, no pages, and a cl: source id", async () => {
    const deps = makeDeps(route);
    const res = await getClOpinionText(105221, deps);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.sourceId).toBe("cl:105221");
    expect(res.value.sourceLabel).toBe("CourtListener");
    expect(res.value.pages).toBeNull();
    expect(res.value.truncated).toBe(false);
    expect(res.value.url).toBe(
      "https://www.courtlistener.com/opinion/105221/brown-v-board-of-education/",
    );
    expect(res.value.text).toContain("Separate educational facilities are inherently unequal.");
    expect(res.value.text).not.toMatch(/<[a-z/]/i);
    expect(res.value.text).not.toContain("<?xml");
    // Footnote reference digits must not leak into the sentence they follow.
    expect(res.value.text).toContain("consolidated opinion.");
    expect(res.value.text).not.toContain("consolidated opinion. 1");
    // Footnote bodies are kept.
    expect(res.value.text).toContain("See Rule 42, Revised Rules of this Court");
  });

  it("asks for the opinion text fields and caches the result", async () => {
    const deps = makeDeps(route);
    await getClOpinionText(105221, deps);
    const url = new URL(deps.calls[0]!.url);
    expect(url.searchParams.get("cluster")).toBe("105221");
    expect(url.searchParams.get("fields")).toContain("html_with_citations");
    await getClOpinionText(105221, deps);
    expect(deps.calls).toHaveLength(1);
  });

  it("falls back to html, then plain_text, when html_with_citations is empty", async () => {
    const page = (o: object) => ({ count: 1, next: null, previous: null, results: [o] });
    const a = makeDeps(() =>
      json(
        page({
          id: 1,
          html_with_citations: "",
          html: "<p>From the html field.</p>",
          plain_text: "",
        }),
      ),
    );
    const resA = await getClOpinionText(1, a);
    expect(resA.ok && resA.value.text).toBe("From the html field.");
    const b = makeDeps(() =>
      json(page({ id: 1, html_with_citations: "", html: "", plain_text: "From the plain text." })),
    );
    const resB = await getClOpinionText(1, b);
    expect(resB.ok && resB.value.text).toBe("From the plain text.");
  });

  it("no opinions is not_found; opinions with no text is unavailable", async () => {
    const empty = makeDeps(() => json({ count: 0, next: null, previous: null, results: [] }));
    expect(await getClOpinionText(2, empty)).toMatchObject({ ok: false, reason: "not_found" });
    const blank = makeDeps(() =>
      json({
        count: 1,
        next: null,
        previous: null,
        results: [{ id: 2, html_with_citations: "", html: "", plain_text: "" }],
      }),
    );
    expect(await getClOpinionText(2, blank)).toMatchObject({ ok: false, reason: "unavailable" });
  });

  it("no token is not_configured", async () => {
    const deps = makeDeps(route, { courtListenerToken: undefined });
    expect(await getClOpinionText(105221, deps)).toMatchObject({
      ok: false,
      reason: "not_configured",
    });
  });
});

describe("findNegativeTreatment", () => {
  const route = (call: Call) => {
    if (call.url.startsWith(`${API}/clusters/105221/`)) return json(fixture("cluster-105221.json"));
    if (call.url.startsWith(`${API}/search/`)) return json(fixture("treatment-brown.json"));
    return undefined;
  };

  it("searches opinions that cite the case's opinion ids with negative-treatment language", async () => {
    const deps = makeDeps(route);
    const res = await findNegativeTreatment(105221, deps);
    expect(deps.calls).toHaveLength(2);

    const url = new URL(deps.calls[1]!.url);
    expect(url.pathname).toBe("/api/rest/v4/search/");
    expect(url.searchParams.get("type")).toBe("o");
    expect(url.searchParams.get("highlight")).toBe("on");
    expect(url.searchParams.get("q")).toBe(
      'cites:(105221) AND (overruled OR abrogated OR "no longer good law" OR disapproved OR superseded)',
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toHaveLength(5);
    const second = res.value[1]!;
    expect(second).toMatchObject({
      citingCaseName: "Benatouil v. Calhoun School",
      citingCite: "39 Misc. 3d 258",
      dateFiled: "2012-12-26",
    });
    expect(second.url).toMatch(/^https:\/\/www\.courtlistener\.com\/opinion\/\d+\//);
    expect(second.snippet).toContain("disapproves");
    expect(second.snippet).not.toContain("<mark>");
    // A citing case with no reporter cite still has a (blank) cite, not undefined.
    expect(res.value[0]!.citingCite).toBe("");
  });

  it("covers every sub-opinion of the cluster", async () => {
    const deps = makeDeps((call) => {
      if (call.url.startsWith(`${API}/clusters/7/`)) {
        return json({
          id: 7,
          docket_id: 1,
          sub_opinions: [`${API}/opinions/70/`, `${API}/opinions/71/`],
        });
      }
      return json({ count: 0, next: null, previous: null, results: [] });
    });
    const res = await findNegativeTreatment(7, deps);
    expect(res).toEqual({ ok: true, value: [] });
    expect(new URL(deps.calls[1]!.url).searchParams.get("q")).toMatch(/^cites:\(70 OR 71\) AND /);
  });

  it("an unknown cluster is not_found; a failing search is unavailable, never an empty pass", async () => {
    const missing = makeDeps(() => undefined);
    expect(await findNegativeTreatment(5, missing)).toMatchObject({
      ok: false,
      reason: "not_found",
    });

    const broken = makeDeps((call) =>
      call.url.startsWith(`${API}/clusters/`)
        ? json(fixture("cluster-105221.json"))
        : new Response("boom", { status: 502 }),
    );
    expect(await findNegativeTreatment(105221, broken)).toMatchObject({
      ok: false,
      reason: "unavailable",
    });
  });

  it("a throttled search is rate_limited with retryAt", async () => {
    const deps = makeDeps((call) =>
      call.url.startsWith(`${API}/clusters/`)
        ? json(fixture("cluster-105221.json"))
        : json({ wait_until: "2026-12-04T12:01:00Z" }, 429),
    );
    expect(await findNegativeTreatment(105221, deps)).toMatchObject({
      ok: false,
      reason: "rate_limited",
      retryAt: "2026-12-04T12:01:00.000Z",
    });
  });

  it("no token is not_configured", async () => {
    const deps = makeDeps(route, { courtListenerToken: undefined });
    expect(await findNegativeTreatment(105221, deps)).toMatchObject({
      ok: false,
      reason: "not_configured",
    });
  });
});

describe("findCitingOpinions", () => {
  const result = (id: number, name: string, date: string) => ({
    cluster_id: id,
    caseName: name,
    dateFiled: date,
    court_id: "scotus",
    citation: [`${id} U.S. 1`],
    absolute_url: `/opinion/${id}/x/`,
    opinions: [{ snippet: `${name} <mark>overruled</mark> it` }],
  });
  const page = (count: number, ...rs: ReturnType<typeof result>[]) => ({ count, results: rs });
  const route = (call: Call) => {
    if (call.url.startsWith(`${API}/clusters/7/`)) {
      return json({ id: 7, sub_opinions: [`${API}/opinions/70/`, `${API}/opinions/71/`] });
    }
    const u = new URL(call.url);
    const order = u.searchParams.get("order_by");
    if (order === "dateFiled desc") return json(page(40, result(1, "Newest", "2020-01-01"), result(2, "Newer", "2019-01-01"), result(7, "Itself", "1990-01-01")));
    if (order === "citeCount desc") return json(page(40, result(3, "Famous", "1950-01-01"), result(1, "Newest", "2020-01-01"), result(4, "Known", "1960-01-01")));
    if (order === "dateFiled asc") return json(page(1, result(5, "Appeal", "1991-01-01")));
    return undefined;
  };

  it("asks most recent and most cited, alternates them, drops the case itself and states the cap", async () => {
    const deps = makeDeps(route);
    const res = await findCitingOpinions(7, deps, { history: false });
    expect(deps.calls.map((c) => new URL(c.url).searchParams.get("order_by"))).toEqual([null, "dateFiled desc", "citeCount desc"]);
    const q = new URL(deps.calls[1]!.url).searchParams.get("q")!;
    expect(q).toMatch(/^cites:\(70 OR 71\) AND \(overruled OR /);
    expect(q).toContain('"called into doubt"');
    expect(res).toMatchObject({ ok: true, value: { found: 40, cap: MAX_CITING_OPINIONS } });
    if (!res.ok) return;
    expect(res.value.opinions.map((o) => o.caseName)).toEqual(["Newest", "Famous", "Newer", "Known"]);
    expect(res.value.opinions[0]).toMatchObject({ citation: "1 U.S. 1", snippet: "Newest overruled it", from: "citing" });
  });

  it("puts the appeal first when history is asked, oldest first", async () => {
    const deps = makeDeps(route);
    const res = await findCitingOpinions(7, deps, { history: true });
    const last = new URL(deps.calls.at(-1)!.url);
    expect(last.searchParams.get("order_by")).toBe("dateFiled asc");
    expect(last.searchParams.get("q")).toMatch(/AND \(reversed OR vacated/);
    expect(res.ok && res.value.opinions[0]).toMatchObject({ caseName: "Appeal", from: "history" });
  });

  it("never returns more than the cap", async () => {
    const many = Array.from({ length: 20 }, (_, i) => result(100 + i, `C${i}`, "2000-01-01"));
    const deps = makeDeps((call) =>
      call.url.startsWith(`${API}/clusters/`) ? json({ id: 7, sub_opinions: [`${API}/opinions/70/`] }) : json(page(20, ...many)),
    );
    const res = await findCitingOpinions(7, deps, { history: true });
    expect(res.ok && res.value.opinions).toHaveLength(MAX_CITING_OPINIONS);
  });

  it("a throttled search fails the read with its retry time; cached searches are not asked again", async () => {
    let throttle = true;
    const deps = makeDeps((call) => {
      if (throttle && new URL(call.url).searchParams.get("order_by") === "citeCount desc") {
        return json({ wait_until: "2026-12-04T12:01:00Z" }, 429);
      }
      return route(call);
    });
    expect(await findCitingOpinions(7, deps, { history: false })).toMatchObject({ ok: false, reason: "rate_limited", retryAt: "2026-12-04T12:01:00.000Z" });
    throttle = false;
    const before = deps.calls.length;
    expect((await findCitingOpinions(7, deps, { history: false })).ok).toBe(true);
    expect(deps.calls.length - before).toBe(1);
  });
});

describe("courtInfo", () => {
  it("knows federal courts", () => {
    expect(courtInfo("scotus")).toMatchObject({ federal: true });
    expect(courtInfo("ca9")).toMatchObject({
      federal: true,
      name: "Court of Appeals for the Ninth Circuit",
    });
    expect(courtInfo("cadc").federal).toBe(true);
    expect(courtInfo("cafc").federal).toBe(true);
    expect(courtInfo("ca11").federal).toBe(true);
    expect(courtInfo("nysd").federal).toBe(true); // district
    expect(courtInfo("nysb").federal).toBe(true); // bankruptcy
  });

  it("does not mistake state courts whose ids end in d or b for federal ones", () => {
    for (const id of ["ny", "cal", "ind", "md", "nd", "sd", "neb", "texapp", "pasuperct"]) {
      expect(courtInfo(id).federal, id).toBe(false);
    }
  });

  it("treats unknown ids as not federal", () => {
    expect(courtInfo("")).toMatchObject({ federal: false });
    expect(courtInfo("zzz-unknown")).toMatchObject({ federal: false });
  });
});

describe("searchOpinions", () => {
  const page = (results: object[]) => json({ count: results.length, results });
  const hit = (over: object = {}) => ({
    cluster_id: 11,
    caseName: "Alpha Realty v. Beta Stores",
    dateFiled: "1999-05-04T00:00:00-07:00",
    court_id: "ny",
    citation: ["93 N.Y.2d 508", "715 N.E.2d 117"],
    absolute_url: "/opinion/11/alpha-realty-v-beta-stores/",
    opinions: [{ snippet: "a <mark>Yellowstone</mark> injunction tolls the\n cure period" }],
    ...over,
  });

  it("narrows the search to the courts given, kept apart from the same words over every court", async () => {
    const deps = makeDeps(() => page([hit()]));
    await searchOpinions({ query: "duty to mitigate", courts: ["nyappdiv", "ny", "ny", "bad id", "NY;drop"] }, deps);
    await searchOpinions({ query: "duty to mitigate" }, deps);
    await searchOpinions({ query: "duty to mitigate", courts: ["ny", "nyappdiv"] }, deps);
    expect(deps.calls.map((c) => new URL(c.url).searchParams.get("court"))).toEqual(["ny nyappdiv", null]);
  });

  it("takes the search's highlight marks out of a found case's name and citations", async () => {
    const deps = makeDeps(() => page([hit({ caseName: "LasikPlus of <mark>Texas</mark>, P.C. v. Mattioli", citation: ["2013 <mark>Tex</mark>. App. LEXIS 14275", "418 S.W.3d 210"] })]));
    const res = await searchOpinions({ query: "covenant not to compete Texas" }, deps);
    expect(res.ok && res.value[0]).toMatchObject({ caseName: "LasikPlus of Texas, P.C. v. Mattioli", citation: "2013 Tex. App. LEXIS 14275", citations: ["2013 Tex. App. LEXIS 14275", "418 S.W.3d 210"] });
  });

  it("knows a state's courts by its full name, and nothing else", () => {
    expect(courtsForState(" new  York ")).toEqual(["ny", "nyappdiv", "nyappterm", "ca2", "nyed", "nynd", "nysd", "nywd", "scotus"]);
    expect(courtsForState("Virginia")).not.toContain("wva");
    expect(courtsForState("Kansas")).not.toContain("ark");
    for (const none of ["", null, undefined, "NY", "Second Circuit", "New York law"]) expect(courtsForState(none)).toBeNull();
  });

  it("searches opinions by keywords, most relevant first, and maps what it found", async () => {
    const deps = makeDeps(() => page([hit()]));
    const res = await searchOpinions({ query: '  "Yellowstone injunction"   cure period New York ' }, deps);
    const url = new URL(deps.calls[0]!.url);
    expect(url.origin + url.pathname).toBe(`${API}/search/`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      type: "o",
      q: '"Yellowstone injunction" cure period New York',
      highlight: "on",
      order_by: "score desc",
    });
    expect(res).toEqual({
      ok: true,
      value: [
        {
          clusterId: 11,
          caseName: "Alpha Realty v. Beta Stores",
          citation: "93 N.Y.2d 508",
          citations: ["93 N.Y.2d 508", "715 N.E.2d 117"],
          courtId: "ny",
          dateFiled: "1999-05-04",
          snippet: "a Yellowstone injunction tolls the cure period",
          url: "https://www.courtlistener.com/opinion/11/alpha-realty-v-beta-stores/",
        },
      ],
    });
  });

  it("leaves out a result with no citation or no name: it could not be cited", async () => {
    const deps = makeDeps(() => page([hit({ cluster_id: 1, citation: [] }), hit({ cluster_id: 2, caseName: "" }), hit({ cluster_id: 3 })]));
    const res = await searchOpinions({ query: "duty to mitigate" }, deps);
    expect(res.ok && res.value.map((c) => c.clusterId)).toEqual([3]);
  });

  it("returns at most six cases, asks once for a repeated search, and sends nothing for an empty one", async () => {
    const deps = makeDeps(() => page(Array.from({ length: 9 }, (_, i) => hit({ cluster_id: i + 1 }))));
    const first = await searchOpinions({ query: "duty to mitigate" }, deps);
    await searchOpinions({ query: "duty  to mitigate" }, deps);
    expect(first.ok && first.value).toHaveLength(6);
    expect(deps.calls).toHaveLength(1);
    expect(await searchOpinions({ query: "   " }, deps)).toEqual({ ok: true, value: [] });
    expect(deps.calls).toHaveLength(1);
  });

  it("remembers its own 429 apart from the checks': the next search isn't sent, a name search still is", async () => {
    const until = "2026-12-04T12:10:00.000Z";
    const deps = makeDeps(
      (call) => (new URL(call.url).searchParams.get("q")!.startsWith("caseName:") ? page([]) : json({ wait_until: until }, 429)),
      { rememberRateLimits: true },
    );
    const first = await searchOpinions({ query: "duty to mitigate" }, deps);
    const second = await searchOpinions({ query: "constructive eviction" }, deps);
    expect(first.ok).toBe(false);
    expect(second).toMatchObject({ ok: false, reason: "rate_limited", retryAt: until });
    expect(deps.calls).toHaveLength(1);
    expect((await searchCaseByName({ caseName: "Alpha v. Beta" }, deps)).ok).toBe(true);
  });

  it("a query cut through a quoted phrase is sent without quotes", async () => {
    const deps = makeDeps(() => page([]));
    await searchOpinions({ query: `${"word ".repeat(58)}"quoted phrase that runs past the cut"` }, deps);
    const q = new URL(deps.calls[0]!.url).searchParams.get("q")!;
    expect(q.length).toBeLessThanOrEqual(300);
    expect(q).not.toContain('"');
  });

  it("says not configured without a token", async () => {
    const deps = makeDeps(() => page([]), { courtListenerToken: undefined });
    expect(await searchOpinions({ query: "duty to mitigate" }, deps)).toMatchObject({ ok: false, reason: "not_configured" });
    expect(deps.calls).toHaveLength(0);
  });
});
