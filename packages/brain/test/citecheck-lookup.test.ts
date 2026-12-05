import { readFileSync } from "node:fs";
import { MemoryCache, type SourceDeps } from "@spector/sources";
import { describe, expect, it } from "vitest";
import { lookUpAll, type LookupOutcome } from "../src/citecheck/lookup";
import type { FoundCitation } from "../src/citecheck/types";

const fixture = (dir: string, name: string) =>
  readFileSync(new URL(`../../sources/test/fixtures/${dir}/${name}`, import.meta.url), "utf8");

const CL = "https://www.courtlistener.com/api/rest/v4";
const LOOKUP_URL = `${CL}/citation-lookup/`;
const DOCKET_URL = `${CL}/dockets/84657/?fields=id,court_id`;
const CAP_US_347 = "https://static.case.law/us/347/CasesMetadata.json";
const CAP_F3D_925 = "https://static.case.law/f3d/925/CasesMetadata.json";

const TEXT = fixture("courtlistener", "lookup-brief.txt");
const LOOKUP = fixture("courtlistener", "lookup-brief.json");
const CAP_US = fixture("cap", "us-347-CasesMetadata.json");
const THROTTLED = fixture("courtlistener", "lookup-throttled.json");
const SEARCH_BROWN = JSON.parse(fixture("courtlistener", "search-brown.json")) as {
  results: Array<Record<string, unknown>>;
};
const DOCKET = fixture("courtlistener", "docket-84657.json");

/** A CAP volume file whose only case starts at page 100 (so 925 F.3d 1339 is absent from it). */
const CAP_F3D = JSON.stringify(
  (JSON.parse(CAP_US) as Array<Record<string, unknown>>).map((c) => ({
    ...c,
    first_page: "100",
    last_page: "120",
    file_name: "0100-01",
  })),
);

const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

type Route = (url: string, init?: RequestInit) => Response | undefined;

function makeDeps(
  routes: Record<string, Response | string | (() => Response)>,
  options: { token?: string | null; extra?: Route } = {},
): SourceDeps & { calls: string[] } {
  const calls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const extra = options.extra?.(url, init);
    if (extra) return extra;
    // A response body can be read once, so a route holding a Response is cloned per request.
    const hit = Object.entries(routes).find(([key]) => url === key || url.startsWith(`${key}?`));
    const value = hit?.[1];
    if (value === undefined) return new Response("not found", { status: 404 });
    if (typeof value === "function") return value();
    return typeof value === "string" ? new Response(value) : value.clone();
  }) as typeof fetch;
  return {
    fetch: fakeFetch,
    cache: new MemoryCache(),
    now: () => new Date("2026-12-04T12:00:00Z"),
    ...(options.token === null ? {} : { courtListenerToken: options.token ?? "test-token" }),
    calls,
  };
}

/** A case citation whose spans are found in `text`. */
function cite(
  text: string,
  core: string,
  over: Partial<FoundCitation> & { id: string },
): FoundCitation {
  const start = text.indexOf(core);
  if (start < 0) throw new Error(`fixture: ${core} not in text`);
  const span = { start, end: start + core.length };
  const [volume, reporter, page] = [
    core.split(" ")[0],
    core.split(" ").slice(1, -1).join(" "),
    core.split(" ").at(-1),
  ];
  return {
    rawText: core,
    fullText: core,
    span,
    fullSpan: span,
    authorityKind: "case",
    resolvesTo: null,
    volume,
    reporter,
    page,
    proposition: null,
    quotedText: null,
    ...over,
  };
}

const brown = (over: Partial<FoundCitation> = {}) =>
  cite(TEXT, "347 U.S. 483", {
    id: "c0",
    caseName: "Brown v. Board of Education",
    year: "1954",
    ...over,
  });
const fake = (over: Partial<FoundCitation> = {}) =>
  cite(TEXT, "925 F.3d 1339", { id: "c1", caseName: "Smith v. Jones", year: "2019", ...over });
const zzyx = (over: Partial<FoundCitation> = {}) =>
  cite(TEXT, "12 Zzyx. 345", { id: "c2", caseName: "Doe v. Roe", year: "1990", ...over });

const BOTH_ASKED = ["CourtListener", "the Caselaw Access Project"];

const lookupRoute = { [LOOKUP_URL]: LOOKUP };
const cap = { [CAP_US_347]: CAP_US, [CAP_F3D_925]: CAP_F3D };
const search = (results: unknown[]) => ({ count: results.length, next: null, results });

describe("lookUpAll: found", () => {
  it("finds Brown through CAP, taking court and date from CAP metadata (R11)", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({ kind: "found", via: "cap" });
    const found = out.c0 as Extract<LookupOutcome, { kind: "found" }>;
    expect(found.case).toMatchObject({
      sourceId: "cap:11301409",
      label: "Caselaw Access Project",
      courtName: "Supreme Court of the United States",
      federal: true,
      decisionDate: "1954-05-17",
      year: "1954",
      firstPage: 483,
      lastPage: 496,
      clusterId: 105221,
    });
    expect(found.case.cap?.id).toBe(11301409);
    // CAP had the case, so the one-per-day docket request was not spent.
    expect(deps.calls.some((c) => c.includes("/dockets/"))).toBe(false);
  });

  it("finds Brown through CourtListener when CAP does not cover the volume (R8)", async () => {
    const deps = makeDeps({ ...lookupRoute, [DOCKET_URL]: DOCKET });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: {
        sourceId: "cl:105221",
        label: "CourtListener",
        courtId: "scotus",
        federal: true,
        decisionDate: "1954-05-17",
        clusterId: 105221,
        cap: null,
        firstPage: null,
      },
    });
  });

  it("still finds the case when the court lookup is rate limited", async () => {
    const deps = makeDeps({ ...lookupRoute, [DOCKET_URL]: () => json(THROTTLED, 429) });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: { courtId: "", federal: false, clusterId: 105221 },
    });
  });

  it("finds via CourtListener when CAP has the volume but not the case", async () => {
    const deps = makeDeps({
      ...lookupRoute,
      [CAP_US_347]: JSON.stringify([]),
      [DOCKET_URL]: DOCKET,
    });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({ kind: "found", via: "courtlistener" });
  });

  it("finds via CAP alone when CourtListener is not configured", async () => {
    const deps = makeDeps({ ...cap }, { token: null });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({ kind: "found", via: "cap", case: { clusterId: null } });
  });

  it("finds via CAP when CourtListener finds several clusters (300)", async () => {
    const lookup300 = JSON.stringify([
      {
        citation: "347 U.S. 483",
        normalized_citations: ["347 U.S. 483"],
        start_index: 47,
        end_index: 59,
        status: 300,
        clusters: [
          { id: 1, case_name: "A", date_filed: "1954-01-01", docket_id: 1, citations: [] },
          { id: 2, case_name: "B", date_filed: "1954-01-02", docket_id: 2, citations: [] },
        ],
      },
    ]);
    const deps = makeDeps({ [LOOKUP_URL]: lookup300, ...cap });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({ kind: "found", via: "cap" });
  });
});

describe("lookUpAll: absent and uncertain", () => {
  it("marks a fake cite absent when CourtListener says 404 and CAP has the volume", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1).toEqual({ kind: "absent", asked: BOTH_ASKED, unpublishedHint: false });
  });

  it("names only CourtListener when CAP does not hold the volume (R8, R2)", async () => {
    const deps = makeDeps({ ...lookupRoute });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1).toMatchObject({ kind: "absent", asked: ["CourtListener"] });
  });

  it("is uncertain, not absent, when CAP could not be read", async () => {
    const deps = makeDeps({ ...lookupRoute, [CAP_F3D_925]: () => new Response("x", { status: 503 }) });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain when CourtListener is down (503)", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: () => new Response("down", { status: 503 }), ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain when CourtListener is not configured and CAP lacks the case", async () => {
    const deps = makeDeps({ ...cap }, { token: null });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain when CourtListener throttles the whole lookup", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: () => json(THROTTLED, 429), ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1).toMatchObject({ kind: "uncertain" });
  });

  it("is uncertain when CourtListener answers 300 and CAP has nothing", async () => {
    const lookup300 = JSON.stringify([
      {
        citation: "925 F.3d 1339",
        normalized_citations: ["925 F.3d 1339"],
        start_index: 146,
        end_index: 159,
        status: 300,
        clusters: [
          { id: 1, case_name: "A", date_filed: "2019-01-01", docket_id: 1, citations: [] },
          { id: 2, case_name: "B", date_filed: "2019-01-02", docket_id: 2, citations: [] },
        ],
      },
    ]);
    const deps = makeDeps({ [LOOKUP_URL]: lookup300, ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain when two CAP cases start on the same page", async () => {
    const dup = JSON.stringify([
      ...(JSON.parse(CAP_F3D) as unknown[]).map((c) => ({
        ...(c as object),
        first_page: "1339",
        last_page: "1350",
      })),
      ...(JSON.parse(CAP_F3D) as unknown[]).map((c) => ({
        ...(c as object),
        id: 5,
        first_page: "1339",
        last_page: "1345",
      })),
    ]);
    const deps = makeDeps({ ...lookupRoute, [CAP_F3D_925]: dup });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });
});

describe("lookUpAll: citations CourtListener did not answer (R10, R14)", () => {
  it("never reads a citation missing from the lookup output as not found", async () => {
    // The lookup returns nothing for 925 F.3d 1339. CAP has the volume without the page. The name
    // search then finds only differently named cases, so nothing can honestly be called absent.
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]", ...cap },
      {
        extra: (url) =>
          url.startsWith(`${CL}/search/`)
            ? json(search([{ ...SEARCH_BROWN.results[0], caseName: "Entirely Different Party" }]))
            : undefined,
      },
    );
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("asks name search for a citation missing from the lookup, and may then call it absent", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]", ...cap },
      { extra: (url) => (url.startsWith(`${CL}/search/`) ? json(search([])) : undefined) },
    );
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1).toEqual({ kind: "absent", asked: BOTH_ASKED, unpublishedHint: true });
  });

  it("is uncertain when the name search itself fails", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]", ...cap },
      {
        extra: (url) =>
          url.startsWith(`${CL}/search/`) ? new Response("down", { status: 503 }) : undefined,
      },
    );
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain for a hit that CourtListener refused with 429", async () => {
    const throttledHit = JSON.stringify([
      {
        citation: "925 F.3d 1339",
        normalized_citations: [],
        start_index: 146,
        end_index: 159,
        status: 429,
        error_message: "Too many citations",
        clusters: [],
      },
    ]);
    const deps = makeDeps({ [LOOKUP_URL]: throttledHit, ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain for citations after the point where CourtListener stopped answering", async () => {
    const filler = `${" lorem ipsum dolor sit amet".repeat(2800)}\n\n`;
    const text = `${TEXT}\n\n${filler}Later, Doe v. Roe, 77 F.3d 9999 (1996), says so.`;
    const first = cite(text, "347 U.S. 483", { id: "c0", caseName: "Brown v. Board of Education" });
    const later = cite(text, "77 F.3d 9999", { id: "c9", caseName: "Doe v. Roe", year: "1996" });
    let posts = 0;
    const deps = makeDeps(
      { ...cap, [CAP_F3D_925]: CAP_F3D, "https://static.case.law/f3d/77/CasesMetadata.json": CAP_F3D },
      {
        extra: (url, init) => {
          if (url !== LOOKUP_URL || init?.method !== "POST") return undefined;
          posts++;
          return posts === 1 ? json(LOOKUP) : json(THROTTLED, 429);
        },
      },
    );
    const out = await lookUpAll(text, [first, later], deps);
    expect(posts).toBe(2);
    expect(out.c0).toMatchObject({ kind: "found" });
    // CAP covers the volume and lacks the page, but CourtListener never answered: not absent.
    expect(out.c9?.kind).toBe("uncertain");
  });
});

describe("lookUpAll: name search for unreadable reporters", () => {
  it("is absent with the unpublished hint when nothing matches the name", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]" },
      { extra: (url) => (url.startsWith(`${CL}/search/`) ? json(search([])) : undefined) },
    );
    const out = await lookUpAll(TEXT, [zzyx()], deps);
    expect(out.c2).toEqual({ kind: "absent", asked: ["CourtListener"], unpublishedHint: true });
  });

  it("finds a case by name when exactly one case has that name and year", async () => {
    const only = SEARCH_BROWN.results[1];
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]" },
      { extra: (url) => (url.startsWith(`${CL}/search/`) ? json(search([only])) : undefined) },
    );
    const out = await lookUpAll(TEXT, [zzyx({ caseName: "Brown v. Board of Education", year: "1954" })], deps);
    expect(out.c2).toMatchObject({
      kind: "found",
      via: "name_search",
      case: { sourceId: "cl:105221", courtId: "scotus", federal: true, clusterId: 105221 },
    });
  });

  it("is uncertain when several cases share the name and year", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]" },
      {
        extra: (url) =>
          url.startsWith(`${CL}/search/`) ? json(search(SEARCH_BROWN.results)) : undefined,
      },
    );
    const out = await lookUpAll(TEXT, [zzyx({ caseName: "Brown v. Board of Education", year: "1954" })], deps);
    expect(out.c2?.kind).toBe("uncertain");
  });

  it("is uncertain, not found, when a real case of that name sits at a page CAP says is empty", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]", ...cap },
      {
        extra: (url) =>
          url.startsWith(`${CL}/search/`) ? json(search([SEARCH_BROWN.results[1]])) : undefined,
      },
    );
    const out = await lookUpAll(
      TEXT,
      [fake({ caseName: "Brown v. Board of Education", year: "1954" })],
      deps,
    );
    expect(out.c1?.kind).toBe("uncertain");
  });

  it("is uncertain when there is no case name to search for", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]" });
    const out = await lookUpAll(TEXT, [zzyx({ caseName: undefined })], deps);
    expect(out.c2?.kind).toBe("uncertain");
  });
});

describe("lookUpAll: short forms and non-cases", () => {
  it("reuses the full cite's outcome for Id. with no extra fetch", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const id = {
      ...cite(TEXT, "Brown v. Board", { id: "c5" }),
      authorityKind: "case" as const,
      resolvesTo: "c0",
      volume: "347",
      reporter: "U.S.",
      page: "483",
      pinCite: "495",
    };
    const alone = makeDeps({ ...lookupRoute, ...cap });
    await lookUpAll(TEXT, [brown()], alone);
    const out = await lookUpAll(TEXT, [brown(), id], deps);
    expect(out.c5).toBe(out.c0);
    expect(deps.calls).toEqual(alone.calls);
  });

  it("follows a chain of short forms to the full cite", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const short = { ...cite(TEXT, "Brown v. Board", { id: "c5" }), resolvesTo: "c0" };
    const id = { ...cite(TEXT, "The Court", { id: "c6" }), resolvesTo: "c5" };
    const out = await lookUpAll(TEXT, [brown(), short, id], deps);
    expect(out.c6).toBe(out.c0);
  });

  it("is uncertain for a short form that could not be tied to a full cite", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const lost = { ...cite(TEXT, "Brown v. Board", { id: "c5" }), volume: undefined, reporter: undefined, page: undefined };
    const out = await lookUpAll(TEXT, [brown(), lost], deps);
    expect(out.c5?.kind).toBe("uncertain");
  });

  it("gives no outcome to statutes and record cites, and makes no request without a case", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const statute = {
      ...cite(TEXT, "Brown v. Board", { id: "s0" }),
      authorityKind: "statute" as const,
    };
    const out = await lookUpAll(TEXT, [statute], deps);
    expect(out).toEqual({});
    expect(deps.calls).toEqual([]);
  });

  it("asks CourtListener once for the text, and CAP once per volume", async () => {
    const deps = makeDeps({ ...lookupRoute, ...cap });
    const again = cite(TEXT, "347 U.S. 483", { id: "c7", caseName: "Brown v. Board of Education" });
    await lookUpAll(TEXT, [brown(), again, fake()], deps);
    expect(deps.calls.filter((c) => c.startsWith("POST")).length).toBe(1);
    expect(deps.calls.filter((c) => c === `GET ${CAP_US_347}`).length).toBe(1);
    expect(deps.calls.filter((c) => c === `GET ${CAP_F3D_925}`).length).toBe(1);
  });
});
