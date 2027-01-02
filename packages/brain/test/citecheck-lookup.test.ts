import { readFileSync } from "node:fs";
import { MemoryCache, type SourceDeps } from "@spector/sources";
import { describe, expect, it, vi } from "vitest";
import { lookUpAll, lookupRetry, sameDecision, type LookupOutcome } from "../src/citecheck/lookup";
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
    // CAP's own citations and the CourtListener cluster's, each once.
    expect(found.case.citations).toContain("347 U.S. 483");
    expect(found.case.citations).toContain("74 S. Ct. 686");
    expect(new Set(found.case.citations).size).toBe(found.case.citations.length);
    expect(found.case.cap?.id).toBe(11301409);
    // CAP had the case, so the one-per-day docket request was not spent.
    expect(deps.calls.some((c) => c.includes("/dockets/"))).toBe(false);
  });

  it("finds Brown through CourtListener when CAP does not cover the volume (R8)", async () => {
    const deps = makeDeps({ ...lookupRoute, [DOCKET_URL]: DOCKET });
    const out = await lookUpAll(TEXT, [brown({ court: "U.S." })], deps);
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
    const cl = out.c0 as Extract<LookupOutcome, { kind: "found" }>;
    expect(cl.case.citations).toEqual(
      expect.arrayContaining(["347 U.S. 483", "74 S. Ct. 686", "98 L. Ed. 873"]),
    );
  });

  it("still finds the case when the court lookup is rate limited", async () => {
    const deps = makeDeps({ ...lookupRoute, [DOCKET_URL]: () => json(THROTTLED, 429) });
    const out = await lookUpAll(TEXT, [brown({ court: "U.S." })], deps);
    // The docket failed, so the court is unknown, but U.S. is a federal-only reporter: never false.
    expect(out.c0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: { courtId: "", courtName: "", federal: true, clusterId: 105221 },
    });
  });

  it("makes no docket request for a CourtListener-only case in a federal reporter (R19)", async () => {
    const deps = makeDeps({ ...lookupRoute, [DOCKET_URL]: DOCKET });
    const out = await lookUpAll(TEXT, [brown()], deps);
    expect(out.c0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: { courtId: "", federal: true, clusterId: 105221 },
    });
    expect(deps.calls.some((c) => c.includes("/dockets/"))).toBe(false);
  });

  describe("a state-reporter case only CourtListener has", () => {
    const stateText = "The rule is settled. See Doe v. Roe, 123 N.Y.2d 45 (2014).";
    const stateLookup = JSON.stringify([
      {
        citation: "123 N.Y.2d 45",
        normalized_citations: ["123 N.Y.2d 45"],
        start_index: stateText.indexOf("123 N.Y.2d 45"),
        end_index: stateText.indexOf("123 N.Y.2d 45") + 13,
        status: 200,
        clusters: [
          {
            id: 77,
            case_name: "Doe v. Roe",
            date_filed: "2014-03-04",
            docket_id: 84657,
            citations: [{ volume: "123", reporter: "N.Y.2d", page: "45" }],
          },
        ],
      },
    ]);
    const state = (over: Partial<FoundCitation> = {}) =>
      cite(stateText, "123 N.Y.2d 45", { id: "n0", caseName: "Doe v. Roe", year: "2014", ...over });

    it("makes no docket request without a court to compare, and leaves federal unknown", async () => {
      const deps = makeDeps({ [LOOKUP_URL]: stateLookup, [DOCKET_URL]: DOCKET });
      const out = await lookUpAll(stateText, [state()], deps);
      expect(out.n0).toMatchObject({
        kind: "found",
        via: "courtlistener",
        case: { courtId: "", courtName: "", federal: null, clusterId: 77, citations: ["123 N.Y.2d 45"] },
      });
      expect(deps.calls.some((c) => c.includes("/dockets/"))).toBe(false);
    });

    it("asks for the court when the brief names one", async () => {
      const deps = makeDeps({ [LOOKUP_URL]: stateLookup, [DOCKET_URL]: DOCKET });
      const out = await lookUpAll(stateText, [state({ court: "N.Y." })], deps);
      expect(out.n0).toMatchObject({ case: { courtId: "scotus", federal: true } });
      expect(deps.calls.filter((c) => c.includes("/dockets/")).length).toBe(1);
    });

    it("stays unknown, not false, when that docket request fails", async () => {
      const deps = makeDeps({
        [LOOKUP_URL]: stateLookup,
        [DOCKET_URL]: () => new Response("down", { status: 503 }),
      });
      const out = await lookUpAll(stateText, [state({ court: "N.Y." })], deps);
      expect(out.n0).toMatchObject({
        kind: "found",
        case: { courtId: "", courtName: "", federal: null },
      });
    });
  });

  it("answers a citation wrapped across lines by sending CourtListener flattened text (R18a)", async () => {
    const wrapped = "The panel agreed. See Doe v. Roe, 12 F.4th\n345 (2d Cir. 2021).";
    const start = wrapped.replace(/\s/g, " ").indexOf("12 F.4th 345");
    let sent = "";
    const deps = makeDeps(
      {},
      {
        extra: (url, init) => {
          if (url !== LOOKUP_URL) return undefined;
          sent = new URLSearchParams(String(init?.body)).get("text") ?? "";
          // CourtListener's finder reads the cite only when it is on one line.
          if (sent.includes("\n")) return json([]);
          return json([
            {
              citation: "12 F.4th 345",
              normalized_citations: ["12 F.4th 345"],
              start_index: start,
              end_index: start + 12,
              status: 200,
              clusters: [
                {
                  id: 9,
                  case_name: "Doe v. Roe",
                  date_filed: "2021-02-03",
                  docket_id: 9,
                  citations: [{ volume: "12", reporter: "F.4th", page: "345" }],
                },
              ],
            },
          ]);
        },
      },
    );
    const c = cite(wrapped, "12 F.4th\n345", {
      id: "w0",
      volume: "12",
      reporter: "F.4th",
      page: "345",
      caseName: "Doe v. Roe",
    });
    const out = await lookUpAll(wrapped, [c], deps);
    expect(sent).toBe(wrapped.replace(/\s/g, " "));
    expect(sent.length).toBe(wrapped.length);
    expect(out.w0).toMatchObject({ kind: "found", via: "courtlistener", case: { federal: true } });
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

describe("lookUpAll: a page inside a case (fix 1)", () => {
  // CourtListener resolves a page inside a case to that case: 347 U.S. 485 answers with Brown, which
  // starts at 483. CAP lists no case starting at 485, so only CAP's range can say where Brown starts.
  const INSIDE = TEXT.replace("347 U.S. 483", "347 U.S. 485");
  const insideLookup = (rewrite?: (clusterCites: Array<Record<string, unknown>>) => void) => {
    const body = JSON.parse(LOOKUP) as Array<Record<string, unknown>>;
    const hit = body[0]!;
    hit.citation = "347 U.S. 485";
    hit.normalized_citations = ["347 U.S. 485"];
    if (rewrite) {
      const cluster = (hit.clusters as Array<{ citations: Array<Record<string, unknown>> }>)[0]!;
      rewrite(cluster.citations);
    }
    return JSON.stringify(body);
  };
  const insideCite = () => cite(INSIDE, "347 U.S. 485", { id: "c0", caseName: "Brown v. Board of Education" });

  it("gives the matched case's own first and last page, from CAP's range", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: insideLookup(), ...cap });
    const out = await lookUpAll(INSIDE, [insideCite()], deps);
    expect(out.c0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: { sourceId: "cl:105221", firstPage: 483, lastPage: 496 },
    });
  });

  it("leaves the pages unknown when CourtListener's case does not list CAP's case's first page", async () => {
    // A different case answered for 485: nothing ties it to the CAP case that spans 485.
    const body = insideLookup((cites) => {
      for (const c of cites) if (c.reporter === "U.S.") c.page = "999";
    });
    const deps = makeDeps({ [LOOKUP_URL]: body, ...cap });
    const out = await lookUpAll(INSIDE, [insideCite()], deps);
    expect(out.c0).toMatchObject({ kind: "found", via: "courtlistener", case: { firstPage: null, lastPage: null } });
  });

  it("finds the one case when CourtListener answers with two records of it", async () => {
    const twice = JSON.parse(insideLookup()) as Array<{ clusters: unknown[] }>;
    twice[0]!.clusters = [twice[0]!.clusters[0], { ...(twice[0]!.clusters[0] as object), id: 999999 }];
    const deps = makeDeps({ [LOOKUP_URL]: JSON.stringify(twice), ...cap });
    const out = await lookUpAll(INSIDE, [insideCite()], deps);
    expect(out.c0).toMatchObject({ kind: "found", case: { firstPage: 483, lastPage: 496 } });
  });

  it("stays ambiguous when the records are not all the case CAP says spans the page", async () => {
    const mixed = JSON.parse(insideLookup()) as Array<{ clusters: Array<{ citations: Array<Record<string, unknown>> }> }>;
    const other = JSON.parse(JSON.stringify(mixed[0]!.clusters[0]!)) as (typeof mixed)[0]["clusters"][0] & { id: number };
    other.id = 999999;
    for (const c of other.citations) if (c.reporter === "U.S.") c.page = "999";
    mixed[0]!.clusters = [mixed[0]!.clusters[0]!, other];
    const deps = makeDeps({ [LOOKUP_URL]: JSON.stringify(mixed), ...cap });
    const out = await lookUpAll(INSIDE, [insideCite()], deps);
    expect(out.c0).toMatchObject({ kind: "uncertain", reason: "More than one case matches this citation." });
  });

  it("leaves the pages unknown when two CAP cases span the page, or none does", async () => {
    const two = JSON.stringify([
      ...(JSON.parse(CAP_US) as unknown[]),
      { ...(JSON.parse(CAP_US) as Array<Record<string, unknown>>)[2], id: 1, first_page: "484", last_page: "490", file_name: "0484-01" },
    ]);
    const outTwo = await lookUpAll(INSIDE, [insideCite()], makeDeps({ [LOOKUP_URL]: insideLookup(), [CAP_US_347]: two }));
    expect(outTwo.c0).toMatchObject({ kind: "found", case: { firstPage: null } });
    const outNone = await lookUpAll(
      INSIDE,
      [insideCite()],
      makeDeps({ [LOOKUP_URL]: insideLookup(), [CAP_US_347]: JSON.stringify([]), [DOCKET_URL]: DOCKET }),
    );
    expect(outNone.c0).toMatchObject({ kind: "found", case: { firstPage: null } });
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
    // A 404 on a published reporter is not the unpublished-decision case.
    expect(out.c1).toEqual({ kind: "absent", asked: ["CourtListener"], unpublishedHint: false });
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
    // The source's "ask again at" travels with the outcome, so the run can ask again instead of giving up.
    const retry = lookupRetry(out);
    expect(retry?.citations).toBe(1);
    expect(out.c1).toMatchObject({ retryAt: expect.any(String) });
    expect(Number.isFinite(Date.parse(retry!.retryAt))).toBe(true);
  });

  it("lookupRetry: nothing to ask again when no citation is waiting on a limit, else the earliest time", () => {
    expect(lookupRetry({ a: { kind: "uncertain", reason: "More than one case matches this citation." } })).toBeNull();
    expect(
      lookupRetry({
        a: { kind: "uncertain", reason: "r", retryAt: "2026-12-06T10:02:00.000Z" },
        b: { kind: "uncertain", reason: "r", retryAt: "2026-12-06T10:01:00.000Z" },
        c: { kind: "absent", asked: ["CourtListener"], unpublishedHint: false },
      }),
    ).toEqual({ retryAt: "2026-12-06T10:01:00.000Z", citations: 2 });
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
  it("never reads a known-reporter citation missing from the lookup output as not found (R10, R18b)", async () => {
    // The lookup returns nothing for 925 F.3d 1339 and CAP does not hold the volume. It is not name
    // searched (a miss on a reporter CourtListener reads says nothing) and not absent.
    const deps = makeDeps({ [LOOKUP_URL]: "[]" });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
    expect(deps.calls.some((c) => c.includes("/search/"))).toBe(false);
  });

  it("stays uncertain when CAP has the volume without the page but CourtListener gave no answer", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]", ...cap });
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1?.kind).toBe("uncertain");
    expect(deps.calls.some((c) => c.includes("/search/"))).toBe(false);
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

describe("lookUpAll: name search for citations CourtListener cannot read", () => {
  const searchRoute = (results: unknown[]): Route => (url) =>
    url.startsWith(`${CL}/search/`) ? json(search(results)) : undefined;

  const LEXIS_TEXT = "He relied on Brown v. Board of Education, 1954 U.S. LEXIS 2094 (1954).";
  const lexis = (over: Partial<FoundCitation> = {}) =>
    cite(LEXIS_TEXT, "1954 U.S. LEXIS 2094", {
      id: "l0",
      caseName: "Brown v. Board of Education",
      year: "1954",
      ...over,
    });

  it("is absent with the unpublished hint when nothing matches the name", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute([]) });
    const out = await lookUpAll(TEXT, [zzyx()], deps);
    expect(out.c2).toEqual({ kind: "absent", asked: ["CourtListener"], unpublishedHint: true });
  });

  it("finds a case by name when the matched case lists the cited citation (R18c)", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute([SEARCH_BROWN.results[1]]) });
    const out = await lookUpAll(LEXIS_TEXT, [lexis()], deps);
    expect(out.l0).toMatchObject({
      kind: "found",
      via: "name_search",
      case: { sourceId: "cl:105221", courtId: "scotus", federal: true, clusterId: 105221 },
    });
  });

  it("is uncertain when the matched case does not list the cited citation", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute([SEARCH_BROWN.results[1]]) });
    const out = await lookUpAll(
      TEXT,
      [zzyx({ caseName: "Brown v. Board of Education", year: "1954" })],
      deps,
    );
    expect(out.c2).toEqual({
      kind: "uncertain",
      reason: "Found a case with this name, but couldn't confirm this citation belongs to it.",
    });
  });

  it("is uncertain when several cases share the name and year but none lists the citation", async () => {
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute(SEARCH_BROWN.results) });
    const out = await lookUpAll(
      TEXT,
      [zzyx({ caseName: "Brown v. Board of Education", year: "1954" })],
      deps,
    );
    expect(out.c2?.kind).toBe("uncertain");
  });

  it("confirms each name-searched citation separately and searches once (N1)", async () => {
    const text = `${LEXIS_TEXT} Again, Brown v. Board of Education, 1954 U.S. LEXIS 9999 (1954).`;
    let searches = 0;
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]" },
      {
        extra: (url) => {
          if (!url.startsWith(`${CL}/search/`)) return undefined;
          searches++;
          return json(search([SEARCH_BROWN.results[1]]));
        },
      },
    );
    const real = cite(text, "1954 U.S. LEXIS 2094", {
      id: "l0",
      caseName: "Brown v. Board of Education",
      year: "1954",
    });
    const bogus = cite(text, "1954 U.S. LEXIS 9999", {
      id: "l1",
      caseName: "Brown v. Board of Education",
      year: "1954",
    });
    const out = await lookUpAll(text, [real, bogus], deps);
    expect(out.l0).toMatchObject({ kind: "found", via: "name_search" });
    expect(out.l1).toEqual({
      kind: "uncertain",
      reason: "Found a case with this name, but couldn't confirm this citation belongs to it.",
    });
    expect(searches).toBe(1);
  });

  it("never name-searches a recognized reporter CourtListener reads, even without a CAP slug (R18d)", async () => {
    const text = "See Doe v. Roe, 12 F.4th 345 (2d Cir. 2021).";
    const c = cite(text, "12 F.4th 345", { id: "f0", caseName: "Doe v. Roe", year: "2021" });
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute([]) });
    const out = await lookUpAll(text, [c], deps);
    expect(out.f0?.kind).toBe("uncertain");
    expect(deps.calls.some((x) => x.includes("/search/"))).toBe(false);
  });

  it("confirms a neutral cite against the cluster's citations", async () => {
    const neutralText = "See Doe v. Roe, 2013 IL App (1st) 111279-U (2013).";
    const c = cite(neutralText, "2013 IL App (1st) 111279-U", {
      id: "u0",
      volume: "2013",
      reporter: "IL App (1st)",
      page: "111279-U",
      caseName: "Doe v. Roe",
      year: "2013",
    });
    const result = {
      ...SEARCH_BROWN.results[1],
      caseName: "Doe v. Roe",
      dateFiled: "2013-05-06",
      citation: ["2013 IL App (1st) 111279-U"],
    };
    const deps = makeDeps({ [LOOKUP_URL]: "[]" }, { extra: searchRoute([result]) });
    const out = await lookUpAll(neutralText, [c], deps);
    expect(out.u0).toMatchObject({ kind: "found", via: "name_search" });
  });

  it("is uncertain when the name search itself fails", async () => {
    const deps = makeDeps(
      { [LOOKUP_URL]: "[]" },
      {
        extra: (url) =>
          url.startsWith(`${CL}/search/`) ? new Response("down", { status: 503 }) : undefined,
      },
    );
    const out = await lookUpAll(TEXT, [zzyx()], deps);
    expect(out.c2?.kind).toBe("uncertain");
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

describe("lookUpAll: the case index (CourtListener's bulk files in our database)", () => {
  const stateText = "The rule is settled. See Doe v. Roe, 123 N.Y.2d 45 (2014).";
  const state = (over: Partial<FoundCitation> = {}) =>
    cite(stateText, "123 N.Y.2d 45", { id: "n0", caseName: "Doe v. Roe", year: "2014", ...over });
  const doe = { clusterId: 77, caseName: "Doe v. Roe", dateFiled: "2014-03-04", courtId: "ny", citations: ["123 N.Y.2d 45"] };
  type Index = NonNullable<SourceDeps["caseIndex"]>;
  const indexOf = (answer: (key: string) => Awaited<ReturnType<Index["lookup"]>> extends (infer R)[] | null ? R : never) => {
    const asked: string[][] = [];
    const caseIndex: Index = {
      lookup: async (cites) => {
        const keys = cites.map((c) => `${c.volume} ${c.reporter} ${c.page}`);
        asked.push(keys);
        return keys.map(answer);
      },
    };
    return { caseIndex, asked };
  };
  const posts = (deps: { calls: string[] }) => deps.calls.filter((c) => c.startsWith("POST"));

  it("finds a case the index holds, with its court, and sends CourtListener nothing", async () => {
    const { caseIndex, asked } = indexOf((k) => (k === "123 N.Y.2d 45" ? [doe] : []));
    const deps = { ...makeDeps({}), caseIndex };
    const out = await lookUpAll(stateText, [state({ court: "N.Y." })], deps);
    expect(out.n0).toMatchObject({
      kind: "found",
      via: "courtlistener",
      case: { sourceId: "cl:77", courtId: "ny", clusterId: 77, decisionDate: "2014-03-04", citations: ["123 N.Y.2d 45"] },
    });
    expect(asked).toEqual([["123 N.Y.2d 45"]]);
    expect(deps.calls.filter((c) => c.includes("courtlistener.com"))).toEqual([]);
  });

  it("never calls a citation absent on the index's word: one it does not hold goes to CourtListener as before", async () => {
    const { caseIndex } = indexOf(() => []);
    const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex };
    const out = await lookUpAll(TEXT, [fake()], deps);
    expect(out.c1).toMatchObject({ kind: "absent", asked: BOTH_ASKED });
    expect(posts(deps)).toHaveLength(1);

    // With CourtListener down and CAP not covering the volume, the index's silence settles nothing.
    const down = { ...makeDeps({ [LOOKUP_URL]: () => json("no", 500) }), caseIndex };
    expect((await lookUpAll(stateText, [state()], down)).n0).toMatchObject({ kind: "uncertain" });
  });

  describe("a citation the index does not hold, settled without CourtListener", () => {
    const brownCase = { clusterId: 105221, caseName: "Brown v. Board of Education", dateFiled: "1954-05-17", courtId: "scotus", citations: ["347 U.S. 483"] };

    it("is absent when CAP shows no case on or across the page and the index holds the volume around it", async () => {
      const around: string[][] = [];
      const { caseIndex } = indexOf(() => []);
      caseIndex.holdsAround = async (cites) => {
        around.push(cites.map((c) => `${c.volume} ${c.reporter} ${c.page}`));
        return cites.map(() => true);
      };
      const deps = { ...makeDeps({ ...cap }), caseIndex };
      const out = await lookUpAll(TEXT, [fake()], deps);
      expect(out.c1).toMatchObject({ kind: "absent", asked: BOTH_ASKED });
      expect(around).toEqual([["925 F.3d 1339"]]);
      expect(deps.calls.filter((c) => c.includes("courtlistener.com"))).toEqual([]);
    });

    it("still asks CourtListener when the index does not hold the volume around the page, or cannot say", async () => {
      for (const answer of [false, null]) {
        const { caseIndex } = indexOf(() => []);
        caseIndex.holdsAround = async (cites) => (answer === null ? null : cites.map(() => answer));
        const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex };
        expect((await lookUpAll(TEXT, [fake()], deps)).c1).toMatchObject({ kind: "absent", asked: BOTH_ASKED });
        expect(posts(deps)).toHaveLength(1);
      }
    });

    it("never asks about the volume when CAP did not read it: the live API settles it", async () => {
      const { caseIndex } = indexOf(() => []);
      const holdsAround = vi.fn(async (cites: readonly unknown[]) => cites.map(() => true));
      caseIndex.holdsAround = holdsAround;
      const down = { ...makeDeps({ [LOOKUP_URL]: () => json("no", 500) }), caseIndex };
      expect((await lookUpAll(stateText, [state()], down)).n0).toMatchObject({ kind: "uncertain" });
      expect(holdsAround).not.toHaveBeenCalled();
    });

    it("finds the case whose pages run across the cited page, by that case's own first page", async () => {
      const inside = TEXT.replace("347 U.S. 483", "347 U.S. 485");
      const { caseIndex, asked } = indexOf((k) => (k === "347 U.S. 483" ? [brownCase] : []));
      const deps = { ...makeDeps({ ...cap }), caseIndex };
      const out = await lookUpAll(inside, [cite(inside, "347 U.S. 485", { id: "c0", caseName: "Smith v. Jones" })], deps);
      expect(out.c0).toMatchObject({
        kind: "found",
        via: "courtlistener",
        case: { sourceId: "cl:105221", firstPage: 483, lastPage: 496 },
      });
      expect(asked).toEqual([["347 U.S. 485"], ["347 U.S. 483"]]);
      expect(deps.calls.filter((c) => c.includes("courtlistener.com"))).toEqual([]);
    });

    it("settles nothing when the index could not answer the look-up, whatever it says about the volume", async () => {
      const caseIndex: Index = { lookup: async () => null, holdsAround: vi.fn(async (cites) => cites.map(() => true)) };
      const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex };
      expect((await lookUpAll(TEXT, [fake()], deps)).c1).toMatchObject({ kind: "absent", asked: BOTH_ASKED });
      expect(posts(deps)).toHaveLength(1);
      expect(caseIndex.holdsAround).not.toHaveBeenCalled();
    });

    it("leaves a page inside a case to CourtListener when the index holds two records on that case's first page", async () => {
      const inside = TEXT.replace("347 U.S. 483", "347 U.S. 485");
      const { caseIndex } = indexOf((k) => (k === "347 U.S. 483" ? [brownCase, { ...brownCase, clusterId: 9 }] : []));
      const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex };
      await lookUpAll(inside, [cite(inside, "347 U.S. 485", { id: "c0", caseName: "Smith v. Jones" })], deps);
      expect(posts(deps)).toHaveLength(1);
    });

    it("leaves a page inside a case to CourtListener when the index does not hold that case either", async () => {
      const inside = TEXT.replace("347 U.S. 483", "347 U.S. 485");
      const { caseIndex } = indexOf(() => []);
      caseIndex.holdsAround = async (cites) => cites.map(() => true);
      const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex };
      await lookUpAll(inside, [cite(inside, "347 U.S. 485", { id: "c0", caseName: "Smith v. Jones" })], deps);
      expect(posts(deps)).toHaveLength(1);
    });
  });

  it("blanks the citations the index settled out of the text CourtListener is sent, offsets unchanged", async () => {
    let sent = "";
    const { caseIndex } = indexOf((k) =>
      k === "347 U.S. 483"
        ? [{ clusterId: 105221, caseName: "Brown v. Board of Education", dateFiled: "1954-05-17", courtId: "scotus", citations: ["347 U.S. 483"] }]
        : [],
    );
    const deps = {
      ...makeDeps(
        { ...cap },
        {
          extra: (url, init) => {
            if (url !== LOOKUP_URL) return undefined;
            sent = new URLSearchParams(String(init?.body)).get("text") ?? "";
            return json(LOOKUP);
          },
        },
      ),
      caseIndex,
    };
    const out = await lookUpAll(TEXT, [brown(), fake()], deps);
    expect(sent).toHaveLength(TEXT.length);
    expect(sent).not.toContain("347 U.S. 483");
    expect(sent).toContain("925 F.3d 1339");
    expect(sent.indexOf("925 F.3d 1339")).toBe(TEXT.indexOf("925 F.3d 1339"));
    expect(out.c0).toMatchObject({ kind: "found" });
    expect(out.c1).toMatchObject({ kind: "absent" });
  });

  it("blanks nothing where a span does not hold the citation's own text, so a neighbour is never cut", async () => {
    let sent = "";
    const { caseIndex } = indexOf((k) =>
      k === "347 U.S. 483" ? [{ clusterId: 105221, caseName: "Brown v. Board of Education", dateFiled: "1954-05-17", courtId: "scotus", citations: ["347 U.S. 483"] }] : [],
    );
    const deps = {
      ...makeDeps(
        { ...cap },
        {
          extra: (url, init) => {
            if (url !== LOOKUP_URL) return undefined;
            sent = new URLSearchParams(String(init?.body)).get("text") ?? "";
            return json(LOOKUP);
          },
        },
      ),
      caseIndex,
    };
    const b = brown();
    const shifted = { ...b, span: { start: b.span.start - 3, end: b.span.end - 3 } };
    const out = await lookUpAll(TEXT, [shifted, fake()], deps);
    expect(sent).toBe(TEXT.replace(/\s/g, " "));
    expect(out.c0).toMatchObject({ kind: "found" });
    expect(out.c1).toMatchObject({ kind: "absent" });
  });

  it("is uncertain, not found, when the index holds two cases at one citation", async () => {
    const { caseIndex } = indexOf(() => [doe, { ...doe, clusterId: 78, caseName: "Roe v. Another Party" }]);
    const deps = { ...makeDeps({}), caseIndex };
    expect((await lookUpAll(stateText, [state()], deps)).n0).toMatchObject({ kind: "uncertain" });
    expect(posts(deps)).toEqual([]);
    // Two records of the same decision are that case: found, the lower-numbered record, with no request.
    const twice = { ...makeDeps({}), caseIndex: indexOf(() => [{ ...doe, clusterId: 78 }, doe]).caseIndex };
    expect((await lookUpAll(stateText, [state()], twice)).n0).toMatchObject({ kind: "found", via: "courtlistener" });
    expect(posts(twice)).toEqual([]);
  });

  it("asks CourtListener for everything when the index cannot answer (not loaded, or it fails)", async () => {
    for (const lookup of [async () => null, async () => Promise.reject(new Error("down"))] as Index["lookup"][]) {
      const deps = { ...makeDeps({ ...lookupRoute, ...cap }), caseIndex: { lookup } };
      const out = await lookUpAll(TEXT, [brown()], deps);
      expect(out.c0).toMatchObject({ kind: "found", via: "cap" });
      expect(posts(deps)).toHaveLength(1);
    }
  });
});

describe("two records of one decision at one citation (600 U.S. 181, seen live 2027-01-02)", () => {
  const record = (id: number, over: Partial<{ caseName: string; dateFiled: string; courtId: string }> = {}) => ({
    id,
    caseName: "Students for Fair Admissions, Inc. v. President and Fellows of Harvard College",
    dateFiled: "2023-06-29",
    courtId: "scotus",
    citations: ["600 U.S. 181"],
    absoluteUrl: "",
    ...over,
  });

  const CITED = "600 U.S. 181";

  it("are one case when the name, the filing date and the court are the same", () => {
    expect(sameDecision([record(10049657), record(9410338)], CITED)).toBe(true);
    expect(sameDecision([record(1), record(2, { caseName: "STUDENTS FOR FAIR ADMISSIONS, INC. v. PRESIDENT AND FELLOWS OF HARVARD COLLEGE" })], CITED)).toBe(true);
  });

  it("stay more than one case when anything differs, or there is nothing to compare", () => {
    expect(sameDecision([record(1), record(2, { caseName: "Students for Fair Admissions, Inc. v. University of North Carolina" })], CITED)).toBe(false);
    expect(sameDecision([record(1), record(2, { dateFiled: "2023-06-30" })], CITED)).toBe(false);
    expect(sameDecision([record(1), record(2, { courtId: "ca1" })], CITED)).toBe(false);
    expect(sameDecision([record(1, { dateFiled: "" }), record(2, { dateFiled: "" })], CITED)).toBe(false);
    expect(sameDecision([record(1)], CITED)).toBe(false);
    // A record that does not list the citation asked for is another case's.
    expect(sameDecision([record(1), { ...record(2), citations: ["600 U.S. 999"] }], CITED)).toBe(false);
    expect(sameDecision([record(1), record(2)], "")).toBe(false);
    expect(sameDecision([], CITED)).toBe(false);
  });
});
