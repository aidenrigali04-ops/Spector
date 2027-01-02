import { readFileSync } from "node:fs";
import { reduceRun, runSummary, type RunEvent } from "@spector/core";
import { MemoryCache, type SourceDeps } from "@spector/sources";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  runCiteCheck,
  treatmentWaitCapSeconds,
  validateCiteCheckDeps,
  type CiteCheckDeps,
} from "../src/citecheck/pipeline";
import {
  citationWork,
  createRunMemo,
  DEFAULT_TREATMENT_MAX_CASES,
  treatmentCapCopy,
  treatmentCaseCap,
  OPINION_UNAVAILABLE_COPY,
  stageCheckBatch,
  stageFind,
  stageLookUp,
  stageTreatment,
} from "../src/citecheck/stages";
import type { FoundCitationRaw, QuoteMatchResult, VerifyClient } from "../src/citecheck/types";
import type { ClaimAudit } from "../src/contracts";
import { MemorySink, RunEmitter } from "../src/events";
import { findIdentityLeaks } from "../src/identity";
import { FIXED_ROLES } from "../src/profiles";
import {
  BrainError,
  publicErrorMessage,
  RunStoppedError,
  type StructuredModel,
  type StructuredRequest,
} from "../src/providers/types";
import { SpendCapReached } from "../src/spend/errors";

// ---------------------------------------------------------------------------------------------
// Fixture sources: the recorded CAP and CourtListener answers for Brown v. Board of Education.

const fixture = (dir: string, name: string) =>
  readFileSync(new URL(`../../sources/test/fixtures/${dir}/${name}`, import.meta.url), "utf8");

const CL = "https://www.courtlistener.com/api/rest/v4";
const LOOKUP_URL = `${CL}/citation-lookup/`;
const CLUSTER_URL = `${CL}/clusters/105221/?fields=id,sub_opinions`;
const SEARCH_URL = `${CL}/search/`;
const CL_OPINIONS_URL = `${CL}/opinions/`;
const CAP_US_347 = "https://static.case.law/us/347/CasesMetadata.json";
const CAP_BROWN_HTML = "https://static.case.law/us/347/html/0483-01.html";

const CAP_US = fixture("cap", "us-347-CasesMetadata.json");
const CITING_TEXT =
  "The district court relied on Brown v. Board of Education, 347 U.S. 483 (1954), and so do we.";
const BROWN_HTML = fixture("cap", "us-347-0483-01.html");
const CLUSTER = fixture("courtlistener", "cluster-105221.json");
const TREATMENT = fixture("courtlistener", "treatment-brown.json");
const RECORDED_LOOKUP = JSON.parse(fixture("courtlistener", "lookup-brief.json")) as Array<
  Record<string, unknown> & { citation: string }
>;
const BROWN_HIT = RECORDED_LOOKUP.find((h) => h.citation === "347 U.S. 483")!;
const FAKE_HIT = RECORDED_LOOKUP.find((h) => h.citation === "925 F.3d 1339")!;

// ---------------------------------------------------------------------------------------------
// The brief: Brown (real, quoted correctly), a made-up F.3d case, and a misquote of Brown by short cite.

const REAL_QUOTE = "Separate educational facilities are inherently unequal.";
const MISQUOTE = "segregation is a fine and lawful practice in public schools.";
const BRIEF =
  `Segregation in public schools is unconstitutional because "${REAL_QUOTE}" ` +
  `Brown v. Board of Education, 347 U.S. 483, 495 (1954). ` +
  `A later panel decision held that agencies always deserve deference on every question. ` +
  `Smith v. Jones, 925 F.3d 1339, 1342 (11th Cir. 2019). ` +
  `The Court also declared that "${MISQUOTE}" Brown, 347 U.S. at 494.`;

function span(text: string, needle: string): { start: number; end: number } {
  const start = text.indexOf(needle);
  if (start < 0) throw new Error(`fixture: ${needle} not in text`);
  return { start, end: start + needle.length };
}

function raw(
  text: string,
  core: string,
  full: string,
  over: Partial<FoundCitationRaw> & Pick<FoundCitationRaw, "id" | "type">,
): FoundCitationRaw {
  return {
    rawText: core,
    normalized: core,
    span: span(text, core),
    fullSpan: span(text, full),
    fullText: full,
    resolvesTo: null,
    ...over,
  };
}

const BRIEF_RAWS: FoundCitationRaw[] = [
  raw(BRIEF, "347 U.S. 483", "Brown v. Board of Education, 347 U.S. 483, 495 (1954)", {
    id: "c0",
    type: "case",
    volume: "347",
    reporter: "U.S.",
    page: "483",
    pinCite: "495",
    year: "1954",
    plaintiff: "Brown",
    defendant: "Board of Education",
  }),
  raw(BRIEF, "925 F.3d 1339", "Smith v. Jones, 925 F.3d 1339, 1342 (11th Cir. 2019)", {
    id: "c1",
    type: "case",
    volume: "925",
    reporter: "F.3d",
    page: "1339",
    pinCite: "1342",
    year: "2019",
    plaintiff: "Smith",
    defendant: "Jones",
  }),
  raw(BRIEF, "347 U.S. at 494", "Brown, 347 U.S. at 494", {
    id: "c2",
    type: "short_case",
    resolvesTo: "c0",
    volume: "347",
    reporter: "U.S.",
    page: "494",
    pinCite: "494",
    plaintiff: "Brown",
  }),
];

// Six case citations (two batch stages): the brief above, then Brown at 493 (a correct quote), a short
// cite of the fake, and an Id. back to Brown at 494 (a correct quote) in the second batch.
const Q2 = "education is perhaps the most important function of state and local governments.";
const Q3 = "a feeling of inferiority as to their status in the community";
const LONG =
  `${BRIEF} Courts stress that "${Q2}" Brown, 347 U.S. at 493. ` +
  `Agencies receive deference on statutory questions in every circuit. Smith, 925 F.3d at 1343. ` +
  `The Court explained that "${Q3}" Id. at 494.`;
const LONG_RAWS: FoundCitationRaw[] = [
  ...BRIEF_RAWS,
  raw(LONG, "347 U.S. at 493", "Brown, 347 U.S. at 493", {
    id: "c3",
    type: "short_case",
    resolvesTo: "c0",
    volume: "347",
    reporter: "U.S.",
    page: "493",
    pinCite: "493",
    plaintiff: "Brown",
  }),
  raw(LONG, "925 F.3d at 1343", "Smith, 925 F.3d at 1343", {
    id: "c4",
    type: "short_case",
    resolvesTo: "c1",
    volume: "925",
    reporter: "F.3d",
    page: "1343",
    pinCite: "1343",
    plaintiff: "Smith",
  }),
  raw(LONG, "Id. at 494", "Id. at 494", { id: "c5", type: "id", resolvesTo: "c3", pinCite: "494" }),
];

/** CourtListener's citation-lookup answer for a text, built from the recorded hits at this text's offsets. */
function lookupFor(
  text: string,
  hits: Array<Record<string, unknown> & { citation: string }>,
): string {
  return JSON.stringify(
    hits
      .filter((h) => text.includes(h.citation))
      .map((h) => {
        const s = span(text, h.citation);
        return { ...h, start_index: s.start, end_index: s.end };
      }),
  );
}

// ---------------------------------------------------------------------------------------------
// Stubs

type Handler = (url: string, init?: RequestInit) => Response | undefined;

function makeSources(
  text: string,
  override: Handler = () => undefined,
): SourceDeps & { calls: string[] } {
  const calls: string[] = [];
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    const custom = override(url, init);
    if (custom) return custom;
    if (url === LOOKUP_URL) return new Response(lookupFor(text, [BROWN_HIT, FAKE_HIT]));
    if (url === CAP_US_347) return new Response(CAP_US);
    if (url === CAP_BROWN_HTML) return new Response(BROWN_HTML);
    if (url === CLUSTER_URL) return new Response(CLUSTER);
    if (url.startsWith(`${SEARCH_URL}?`)) return new Response(TREATMENT);
    // Each later opinion's full text: it cites Brown and says nothing against it.
    if (url.startsWith(`${CL_OPINIONS_URL}?cluster=`)) {
      return new Response(
        JSON.stringify({
          results: [{ id: 1, plain_text: CITING_TEXT, absolute_url: "/opinion/1/later/" }],
        }),
      );
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return {
    fetch: fakeFetch,
    cache: new MemoryCache(),
    courtListenerToken: "test-token",
    calls,
  };
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/[“”"‘’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Finds the quote on the opinion's pages, as the verify service would (exact matches only). */
async function stubMatchQuote(
  quote: string,
  pages: Array<{ page: number; text: string }> | null,
  text: string,
): Promise<QuoteMatchResult> {
  const q = squash(quote);
  const hit = pages?.find((p) => squash(p.text).includes(q));
  if (hit) {
    return {
      status: "exact",
      similarity: 1,
      page: hit.page,
      endPage: hit.page,
      matchedText: quote,
      diff: null,
    };
  }
  if (!pages && squash(text).includes(q)) {
    return {
      status: "exact",
      similarity: 1,
      page: null,
      endPage: null,
      matchedText: quote,
      diff: null,
    };
  }
  return {
    status: "not_found",
    similarity: 0,
    page: null,
    endPage: null,
    matchedText: null,
    diff: null,
  };
}

function makeVerify(
  raws: FoundCitationRaw[],
  over: Partial<VerifyClient> = {},
): VerifyClient & { quoteCalls: string[] } {
  const quoteCalls: string[] = [];
  return {
    async extract() {
      return raws;
    },
    async documentText() {
      throw new Error("not used");
    },
    async matchQuote(quote, pages, text) {
      quoteCalls.push(quote);
      return stubMatchQuote(quote, pages, text);
    },
    quoteCalls,
    ...over,
  };
}

const SUPPORT_QUOTE = "Separate educational facilities are inherently unequal";

/** Auditor and tie-breaker say supported (quoting Brown); the treatment classifier calls every snippet neutral. */
function makeModel(over: { auditor?: () => unknown } = {}) {
  const calls: StructuredRequest<unknown>[] = [];
  const model: StructuredModel = {
    async generate<T>(req: StructuredRequest<T>) {
      calls.push(req as StructuredRequest<unknown>);
      let data: unknown;
      if (req.binding === FIXED_ROLES.auditor || req.binding.model === FIXED_ROLES.tiebreaker.model) {
        const audit: ClaimAudit = {
          claimId: "x",
          verdict: "supported",
          supportingQuote: SUPPORT_QUOTE,
          reason: "The opinion holds this.",
        };
        data = req.binding === FIXED_ROLES.auditor && over.auditor ? over.auditor() : audit;
      } else {
        data = { treatment: "neutral", reason: "Cites the case without questioning it." };
      }
      return {
        data: data as T,
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 },
        servedByFallback: false,
      };
    },
  };
  return { model, calls };
}

function makeDeps(
  text: string,
  options: {
    raws?: FoundCitationRaw[];
    fetch?: Handler;
    verify?: Partial<VerifyClient>;
    auditor?: () => unknown;
    maxCitations?: number;
    spectorModel?: CiteCheckDeps["spectorModel"];
    mode?: CiteCheckDeps["mode"];
    treatmentWaitCapSeconds?: number;
  } = {},
) {
  const sources = makeSources(text, options.fetch);
  const verify = makeVerify(options.raws ?? BRIEF_RAWS, options.verify);
  const { model, calls } = makeModel(options.auditor ? { auditor: options.auditor } : {});
  const deps: CiteCheckDeps = {
    sources,
    verify,
    model,
    spectorModel: options.spectorModel ?? "fyse",
    ...(options.mode !== undefined ? { mode: options.mode } : {}),
    maxCitations: options.maxCitations ?? 150,
    today: "2026-12-04",
    ...(options.treatmentWaitCapSeconds !== undefined
      ? { treatmentWaitCapSeconds: options.treatmentWaitCapSeconds }
      : {}),
  };
  return { deps, sources, verify, modelCalls: calls };
}

const run = (deps: CiteCheckDeps, text = BRIEF, sinks = [] as MemorySink[]) =>
  runCiteCheck({ runId: "run-1", documentName: "brief.docx", text }, deps, sinks);

type Of<K extends RunEvent["type"]> = Extract<RunEvent, { type: K }>;
const ofType = <K extends RunEvent["type"]>(events: RunEvent[], type: K) =>
  events.filter((e): e is Of<K> => e.type === type);
const checks = (events: RunEvent[], id: string) =>
  Object.fromEntries(
    ofType(events, "check_completed")
      .filter((e) => e.citationId === id)
      .map((e) => [e.kind, e]),
  );
const badgeOf = (events: RunEvent[], id: string) =>
  ofType(events, "badge_assigned").find((e) => e.citationId === id)?.badge;

const SIX = [
  "existence",
  "metadata",
  "pin_cite",
  "quote_fidelity",
  "proposition_support",
  "treatment",
];

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------

describe("RunEmitter continuation", () => {
  it("starts at startSeq and reports the next seq", async () => {
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink], () => new Date("2026-12-04T00:00:00Z"), {
      startSeq: 10,
    });
    expect(emitter.nextSeq).toBe(10);
    await emitter.emit({ type: "run_started", task: "t", spectorModel: "auto" });
    expect(sink.events[0]!.seq).toBe(10);
    expect(emitter.nextSeq).toBe(11);
  });

  it("starts at 0 by default", async () => {
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink]);
    await emitter.emit({ type: "run_started", task: "t", spectorModel: "auto" });
    expect(sink.events[0]!.seq).toBe(0);
  });
});

describe("runCiteCheck: a 3-citation brief", () => {
  it("verifies Brown, fails the fake, and catches the misquote", async () => {
    const { deps } = makeDeps(BRIEF);
    const events = await run(deps);

    expect(badgeOf(events, "c0")).toBe("verified");
    expect(badgeOf(events, "c1")).toBe("unverified");
    expect(badgeOf(events, "c2")).toBe("unverified");

    const view = reduceRun(events);
    expect(view.status).toBe("done");
    expect(view.citations.map((c) => c.id)).toEqual(["c0", "c1", "c2"]);
    expect(runSummary(view, "2026-12-04T12:00:00Z")).toBe(
      "3 citations: 1 not found, 1 mismatch, 1 verified · checked Dec 4, 2026",
    );

    // Every case citation gets all six checks.
    for (const id of ["c0", "c1", "c2"])
      expect(Object.keys(checks(events, id)).sort()).toEqual([...SIX].sort());

    const brown = checks(events, "c0");
    expect(brown.existence!.outcome).toBe("pass");
    expect(brown.metadata!.outcome).toBe("pass");
    expect(brown.quote_fidelity!.outcome).toBe("pass");
    expect(brown.pin_cite!.outcome).toBe("pass");
    expect(brown.proposition_support!.outcome).toBe("pass");
    expect(brown.treatment).toMatchObject({ outcome: "pass" });
    expect(brown.treatment!.reason).toBe(
      "No negative treatment found in CourtListener as of 2026-12-04",
    );

    const fake = checks(events, "c1");
    expect(fake.existence).toMatchObject({
      outcome: "fail",
      reason: "Could not find this case in CourtListener",
    });
    for (const kind of SIX.slice(1)) {
      expect(fake[kind]).toMatchObject({
        outcome: "out_of_coverage",
        reason: "Skipped because the case wasn't found",
      });
    }

    const misquote = checks(events, "c2");
    expect(misquote.existence!.outcome).toBe("pass");
    expect(misquote.quote_fidelity!.outcome).toBe("fail");
    // The short form's metadata is its full citation's.
    expect(misquote.metadata).toMatchObject({
      outcome: brown.metadata!.outcome,
      reason: brown.metadata!.reason,
    });

    // The quote was matched on page 495.
    expect(ofType(events, "passage_matched")).toEqual([
      expect.objectContaining({ citationId: "c0", page: 495 }),
    ]);
    // Steps in order.
    expect(ofType(events, "step_started").map((e) => e.step)).toEqual([
      "read_document",
      "find_citations",
      "look_up",
    ]);
    expect(events[0]!.type).toBe("run_started");
    expect(events[0]).not.toHaveProperty("mode");
    expect(events.at(-1)!.type).toBe("run_completed");
    // Found cases name their source.
    expect(ofType(events, "source_opened").map((e) => e.citationId)).toEqual(["c0", "c2"]);
  });

  it("emits seqs that strictly increase from 0 with no duplicates", async () => {
    const { deps } = makeDeps(BRIEF);
    const sink = new MemorySink();
    const events = await run(deps, BRIEF, [sink]);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
    expect(sink.events).toEqual(events);
  });

  it("never puts a provider name in any event payload", async () => {
    const { deps } = makeDeps(BRIEF, { spectorModel: "anton-3" });
    const events = await run(deps);
    expect(events.length).toBeGreaterThan(10);
    for (const e of events) {
      const payload = JSON.stringify(e);
      expect(findIdentityLeaks(payload)).toEqual([]);
      expect(payload).not.toMatch(/claude|gemini|anthropic|google|opus|sonnet|haiku/i);
    }
  });

  it("asks the tie-breaker on every claim for Anton 3 only", async () => {
    const tiebreaks = (calls: StructuredRequest<unknown>[]) =>
      calls.filter((c) => c.binding.model === FIXED_ROLES.tiebreaker.model).length;
    const fyse = makeDeps(BRIEF, { spectorModel: "fyse" });
    await run(fyse.deps);
    expect(tiebreaks(fyse.modelCalls)).toBe(0);
    const anton = makeDeps(BRIEF, { spectorModel: "anton-3" });
    await run(anton.deps);
    // Brown and its short cite: two support reviews, each with a tie-breaker.
    expect(tiebreaks(anton.modelCalls)).toBe(2);
  });
});

describe("runCiteCheck: short forms", () => {
  it("short cites reuse the full cite's lookup and opinion", async () => {
    const { deps, sources } = makeDeps(BRIEF);
    const events = await run(deps);
    const count = (pred: (c: string) => boolean) => sources.calls.filter(pred).length;
    expect(count((c) => c.includes("/citation-lookup/"))).toBe(1);
    expect(count((c) => c.endsWith(CAP_US_347))).toBe(1);
    expect(count((c) => c.endsWith(CAP_BROWN_HTML))).toBe(1);
    // Treatment is one read for the case, not one per citation: most recent and most cited (no appeal search
    // for the Supreme Court).
    expect(count((c) => c.includes("/clusters/105221/"))).toBe(1);
    expect(count((c) => c.includes("/search/"))).toBe(2);
    const opened = ofType(events, "source_opened");
    expect(opened.find((e) => e.citationId === "c2")!.sourceId).toBe(
      opened.find((e) => e.citationId === "c0")!.sourceId,
    );
  });
});

describe("runCiteCheck: coverage", () => {
  it("no case citations completes cleanly", async () => {
    const text =
      "Every person who deprives another of a federal right is liable. 42 U.S.C. § 1983.";
    const raws: FoundCitationRaw[] = [
      raw(text, "42 U.S.C. § 1983", "42 U.S.C. § 1983", { id: "c0", type: "law", section: "1983" }),
    ];
    const { deps, sources } = makeDeps(text, { raws });
    const events = await run(deps, text);
    expect(events.at(-1)!.type).toBe("run_completed");
    expect(badgeOf(events, "c0")).toBe("out_of_coverage");
    const statute = checks(events, "c0");
    for (const kind of SIX) {
      expect(statute[kind]).toMatchObject({
        outcome: "out_of_coverage",
        reason: "Statutes and record cites aren't checked yet",
      });
    }
    expect(ofType(events, "citation_extracted")[0]).toMatchObject({ authorityKind: "statute" });
    const view = reduceRun(events);
    expect(view.status).toBe("done");
    expect(runSummary(view, "2026-12-04T12:00:00Z")).toBe(
      "No case citations found · 1 other citation unchecked",
    );
    expect(sources.calls).toEqual([]);
  });

  it("a United States Code citation is read in our copy of the Code when there is one", async () => {
    const text = "Every person who deprives another of a federal right “shall be liable to the party injured.” 42 U.S.C. § 1983.";
    const raws: FoundCitationRaw[] = [raw(text, "42 U.S.C. § 1983", "42 U.S.C. § 1983", { id: "c0", type: "law", section: "1983" })];
    const { deps, sources } = makeDeps(text, { raws });
    const body = "Every person who, under color of any statute, subjects any citizen to the deprivation of any rights, shall be liable to the party injured in an action at law.";
    const asked: unknown[] = [];
    const lawText = {
      section: async (cite: unknown) => {
        asked.push(cite);
        return {
          release: { corpus: "usc", release: "119-162not155", through: "2026-12-17" },
          sections: [{ corpus: "usc", title: "42", section: "1983", heading: "Civil action for deprivation of rights", body, credit: "", status: "", chapter: "", titleName: "" }],
        };
      },
      search: async () => null,
    };
    const events = await run({ ...deps, sources: { ...deps.sources, lawText } }, text);
    expect(events.at(-1)!.type).toBe("run_completed");
    expect(asked).toEqual([expect.objectContaining({ corpus: "usc", title: "42", section: "1983" })]);
    const statute = checks(events, "c0");
    expect(statute.existence).toMatchObject({ outcome: "pass", reason: "42 U.S.C. § 1983 is in the United States Code, current through Dec 17, 2026" });
    expect(statute.treatment).toMatchObject({ outcome: "pass" });
    expect(statute.proposition_support).toMatchObject({ outcome: "out_of_coverage", reason: "Whether the section says what the sentence says isn't checked yet" });
    // Support is not judged, so the badge is grey and never green.
    expect(badgeOf(events, "c0")).toBe("out_of_coverage");
    expect(runSummary(reduceRun(events), "2026-12-04T12:00:00Z")).toBe("No case citations found · 1 statute, regulation or rule read against the official text");
    expect(sources.calls).toEqual([]);
  });

  it("citation cap marks the rest unchecked", async () => {
    const { deps, verify } = makeDeps(BRIEF, { maxCitations: 2 });
    const events = await run(deps);
    expect(badgeOf(events, "c2")).toBe("out_of_coverage");
    const over = checks(events, "c2");
    for (const kind of SIX) {
      expect(over[kind]).toMatchObject({
        outcome: "out_of_coverage",
        reason: "Unchecked: this run's limit is 2 citations",
      });
    }
    // Never silently dropped: it was extracted and shown.
    expect(ofType(events, "citation_extracted").map((e) => e.citationId)).toEqual([
      "c0",
      "c1",
      "c2",
    ]);
    expect(badgeOf(events, "c0")).toBe("verified");
    expect(badgeOf(events, "c1")).toBe("unverified");
    // The over-cap misquote was never checked.
    expect(verify.quoteCalls).toEqual([REAL_QUOTE]);
    expect(reduceRun(events).status).toBe("done");
  });
});

describe("runCiteCheck: failures stay with their citation", () => {
  it("R30: a check that throws is uncertain and the run completes", async () => {
    const { deps } = makeDeps(BRIEF, {
      verify: {
        async matchQuote(quote, pages, text) {
          if (quote === REAL_QUOTE) throw new Error("socket hang up");
          return stubMatchQuote(quote, pages, text);
        },
      },
    });
    const events = await run(deps);
    expect(events.at(-1)!.type).toBe("run_completed");
    const brown = checks(events, "c0");
    expect(brown.quote_fidelity).toMatchObject({
      outcome: "uncertain",
      reason: "This check couldn't finish",
    });
    // The pin cite does not use a quote location that was never found.
    expect(brown.pin_cite!.outcome).toBe("uncertain");
    expect(brown.proposition_support!.outcome).toBe("pass");
    expect(badgeOf(events, "c0")).toBe("caution");
    // Other citations carry on.
    expect(badgeOf(events, "c1")).toBe("unverified");
    expect(checks(events, "c2").quote_fidelity!.outcome).toBe("fail");
  });

  it("a spend stop fails the whole run with a plain message, never one uncertain check", async () => {
    const { deps } = makeDeps(BRIEF, {
      auditor: () => {
        throw new SpendCapReached("cap_reached", "The spend cap of $30.00 would be passed");
      },
    });
    const events = await run(deps);
    const last = events.at(-1)!;
    expect(last.type).toBe("run_failed");
    expect(last).toMatchObject({
      error: publicErrorMessage(new SpendCapReached("cap_reached", "x")),
    });
    expect(JSON.stringify(last)).not.toMatch(
      /\$30|cap of|claude|gemini|anthropic|google|opus|sonnet|haiku/i,
    );
    expect(events.some((e) => e.type === "run_completed")).toBe(false);
  });

  it("R30: a model check that throws a non-Brain error is uncertain", async () => {
    const { deps } = makeDeps(BRIEF, {
      auditor: () => {
        throw new TypeError("cannot read properties of undefined");
      },
    });
    const events = await run(deps);
    expect(events.at(-1)!.type).toBe("run_completed");
    expect(checks(events, "c0").proposition_support).toMatchObject({
      outcome: "uncertain",
      reason: "This check couldn't finish",
    });
    expect(badgeOf(events, "c0")).toBe("caution");
  });

  it("R31: an existence the lookup couldn't settle skips the other five", async () => {
    const text =
      "A panel held that agencies always deserve deference here. Smith v. Jones, 925 F.3d 1339 (11th Cir. 2019).";
    const raws = [
      raw(text, "925 F.3d 1339", "Smith v. Jones, 925 F.3d 1339 (11th Cir. 2019)", {
        id: "c0",
        type: "case",
        volume: "925",
        reporter: "F.3d",
        page: "1339",
        year: "2019",
        plaintiff: "Smith",
        defendant: "Jones",
      }),
    ];
    const { deps } = makeDeps(text, {
      raws,
      fetch: (url) => (url === LOOKUP_URL ? new Response("{}", { status: 503 }) : undefined),
    });
    const events = await run(deps, text);
    const c = checks(events, "c0");
    expect(c.existence!.outcome).toBe("uncertain");
    for (const kind of SIX.slice(1)) {
      expect(c[kind]).toMatchObject({
        outcome: "out_of_coverage",
        reason: "Skipped because the case couldn't be confirmed",
      });
    }
    expect(badgeOf(events, "c0")).toBe("caution");
    expect(events.at(-1)!.type).toBe("run_completed");
  });

  it("R9: an opinion that can't be fetched makes quote, pin cite and support uncertain, never fail", async () => {
    const { deps, modelCalls } = makeDeps(BRIEF, {
      fetch: (url) =>
        url === CAP_BROWN_HTML
          ? new Response("busy", { status: 503 })
          : url.startsWith(CL_OPINIONS_URL)
            ? new Response("busy", { status: 503 })
            : undefined,
    });
    const events = await run(deps);
    for (const id of ["c0", "c2"]) {
      const c = checks(events, id);
      expect(c.existence!.outcome).toBe("pass");
      expect(c.metadata!.outcome).toBe("pass");
      for (const kind of ["quote_fidelity", "pin_cite", "proposition_support"]) {
        expect(c[kind]!.outcome).toBe("uncertain");
        expect(c[kind]!.reason).toMatch(/opinion/i);
      }
      expect(badgeOf(events, id)).toBe("caution");
    }
    // No support review without the opinion.
    expect(modelCalls.filter((c) => c.binding === FIXED_ROLES.auditor)).toHaveLength(0);
    expect(ofType(events, "passage_matched")).toEqual([]);
  });

  it("a find failure fails the run with a public message", async () => {
    const { deps } = makeDeps(BRIEF, {
      verify: {
        async extract() {
          throw new Error("ECONNREFUSED 127.0.0.1:8000 (anthropic)");
        },
      },
    });
    const events = await run(deps);
    const last = events.at(-1)!;
    expect(last).toMatchObject({
      type: "run_failed",
      error: "Something went wrong. Please try again.",
    });
    expect(reduceRun(events).status).toBe("failed");
  });

  it("a sink failure fails the run", async () => {
    const { deps } = makeDeps(BRIEF);
    let writes = 0;
    const flaky = {
      write() {
        writes += 1;
        if (writes === 5) throw new Error("disk full");
      },
    };
    const events = await runCiteCheck(
      { runId: "run-1", documentName: "brief.docx", text: BRIEF },
      deps,
      [flaky],
    );
    expect(events.at(-1)).toMatchObject({ type: "run_failed" });
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
  });
});

describe("runCiteCheck: treatment waits for a rate limit", () => {
  const throttled = () =>
    new Response(JSON.stringify({ wait_until: new Date(Date.now() + 60_000).toISOString() }), {
      status: 429,
    });

  it("holds the badge, waits until retryAt, then finishes treatment", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-04T12:00:00Z") });
    let searches = 0;
    const { deps } = makeDeps(BRIEF, {
      fetch: (url) => {
        if (!url.startsWith(`${SEARCH_URL}?`)) return undefined;
        searches += 1;
        return searches === 1 ? throttled() : undefined;
      },
    });
    const sink = new MemorySink();
    const done = run(deps, BRIEF, [sink]);

    await vi.advanceTimersByTimeAsync(30_000);
    // The fake is settled; Brown and its short cite wait for treatment.
    expect(badgeOf(sink.events, "c1")).toBe("unverified");
    expect(badgeOf(sink.events, "c0")).toBeUndefined();
    expect(badgeOf(sink.events, "c2")).toBeUndefined();
    expect(checks(sink.events, "c0").treatment).toBeUndefined();

    await vi.advanceTimersByTimeAsync(31_000);
    const events = await done;
    // The throttled search, then the retry's two (most recent, most cited).
    expect(searches).toBe(3);
    expect(checks(events, "c0").treatment!.outcome).toBe("pass");
    expect(badgeOf(events, "c0")).toBe("verified");
    expect(badgeOf(events, "c2")).toBe("unverified");
    expect(
      ofType(events, "check_completed").filter(
        (e) => e.kind === "treatment" && e.citationId === "c0",
      ),
    ).toHaveLength(1);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
    expect(events.at(-1)!.type).toBe("run_completed");
  });

  it("gives up after the wait cap: treatment out of coverage, badges assigned", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-04T12:00:00Z") });
    const { deps } = makeDeps(BRIEF, {
      treatmentWaitCapSeconds: 30,
      fetch: (url) => (url.startsWith(`${SEARCH_URL}?`) ? throttled() : undefined),
    });
    const done = run(deps);
    await vi.advanceTimersByTimeAsync(120_000);
    const events = await done;
    expect(checks(events, "c0").treatment).toMatchObject({
      outcome: "out_of_coverage",
      reason: "Treatment couldn't be checked: the case database asked us to slow down",
    });
    expect(badgeOf(events, "c0")).toBe("out_of_coverage");
    expect(badgeOf(events, "c2")).toBe("unverified");
    expect(events.at(-1)!.type).toBe("run_completed");
  });
});

describe("stageCheckBatch", () => {
  it("returns pending treatment with a retry time instead of a badge", async () => {
    const { deps } = makeDeps(BRIEF, {
      fetch: (url) =>
        url.startsWith(`${SEARCH_URL}?`)
          ? new Response(JSON.stringify({ wait_until: "2026-12-04T12:01:00Z" }), { status: 429 })
          : undefined,
    });
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink]);
    const found = await stageFind(emitter, BRIEF, deps);
    const lookups = await stageLookUp(emitter, BRIEF, found, deps);
    const work = citationWork(found, lookups, deps.maxCitations);
    const { pendingTreatment } = await stageCheckBatch(emitter, work, deps);
    expect(pendingTreatment.map((p) => p.id).sort()).toEqual(["c0", "c2"]);
    expect(pendingTreatment[0]!.retryAt).toBe("2026-12-04T12:01:00.000Z");
    expect(badgeOf(sink.events, "c0")).toBeUndefined();
    expect(badgeOf(sink.events, "c1")).toBe("unverified");
  });
});

describe("a stopped run starts no new work (N7 fix round 1)", () => {
  async function prepare(deps: CiteCheckDeps) {
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink]);
    const found = await stageFind(emitter, BRIEF, deps);
    const lookups = await stageLookUp(emitter, BRIEF, found, deps);
    return { sink, emitter, work: citationWork(found, lookups, deps.maxCitations) };
  }

  it("stopped before the batch: no model call, no source call, RunStoppedError, no event for any citation", async () => {
    const { deps, sources, modelCalls } = makeDeps(BRIEF);
    const { sink, emitter, work } = await prepare(deps);
    const sourceCalls = sources.calls.length;
    const before = sink.events.length;
    await expect(
      stageCheckBatch(emitter, work, { ...deps, stopped: () => true }),
    ).rejects.toBeInstanceOf(RunStoppedError);
    expect(modelCalls.length).toBe(0);
    expect(sources.calls.length).toBe(sourceCalls);
    expect(sink.events.length).toBe(before);
  });

  it("stopped while the batch runs: no model call starts after it, and nothing reads as uncertain", async () => {
    const { deps, verify, modelCalls } = makeDeps(BRIEF);
    const { sink, emitter, work } = await prepare(deps);
    // Stop is pressed once the first quote check has run, before any citation reaches its model calls.
    const stopped = () => verify.quoteCalls.length > 0;
    await expect(stageCheckBatch(emitter, work, { ...deps, stopped })).rejects.toBeInstanceOf(
      RunStoppedError,
    );
    expect(verify.quoteCalls.length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(modelCalls.length).toBe(0);
    expect(ofType(sink.events, "check_completed").some((e) => e.outcome === "uncertain")).toBe(
      false,
    );
  });

  it("stageTreatment starts nothing once stopped", async () => {
    const { deps, modelCalls } = makeDeps(BRIEF, {
      fetch: (url) =>
        url.startsWith(`${SEARCH_URL}?`)
          ? new Response(JSON.stringify({ wait_until: "2026-12-04T12:01:00Z" }), { status: 429 })
          : undefined,
    });
    const { emitter, work } = await prepare(deps);
    const { pendingTreatment } = await stageCheckBatch(emitter, work, deps);
    expect(pendingTreatment.length).toBeGreaterThan(0);
    const calls = modelCalls.length;
    await expect(
      stageTreatment(emitter, pendingTreatment, { ...deps, stopped: async () => true }, false),
    ).rejects.toBeInstanceOf(RunStoppedError);
    expect(modelCalls.length).toBe(calls);
  });

  const isAuditor = (r: StructuredRequest<unknown>) => r.binding === FIXED_ROLES.auditor;
  const isClassifier = (r: StructuredRequest<unknown>) => r.binding === FIXED_ROLES.treatmentPassage;

  it("stopped while the auditor is in flight: its call finishes, the tie-break never starts, and it is not uncertain", async () => {
    // anton-3 sends every citation to the tie-breaker as well.
    const { deps, modelCalls } = makeDeps(BRIEF, { spectorModel: "anton-3" });
    const { sink, emitter, work } = await prepare(deps);
    const stopped = () => modelCalls.some(isAuditor);
    await expect(stageCheckBatch(emitter, work, { ...deps, stopped })).rejects.toBeInstanceOf(
      RunStoppedError,
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(modelCalls.some(isAuditor)).toBe(true);
    expect(modelCalls.some((r) => r.binding.model === FIXED_ROLES.tiebreaker.model)).toBe(false);
    expect(
      ofType(sink.events, "check_completed").some((e) => e.kind === "proposition_support"),
    ).toBe(false);
  });

  it("stopped during the source search: no classifier call starts, and it is not uncertain", async () => {
    let searched = false;
    const { deps, modelCalls } = makeDeps(BRIEF, {
      fetch: (url) => {
        if (url.startsWith(`${SEARCH_URL}?`)) searched = true;
        return undefined;
      },
    });
    const { sink, emitter, work } = await prepare(deps);
    await expect(
      stageCheckBatch(emitter, work, { ...deps, stopped: () => searched }),
    ).rejects.toBeInstanceOf(RunStoppedError);
    expect(searched).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(modelCalls.filter(isClassifier)).toHaveLength(0);
    expect(ofType(sink.events, "check_completed").some((e) => e.kind === "treatment")).toBe(false);
  });

  it("a stop is public as a stop, never as a failure or a provider", () => {
    const msg = publicErrorMessage(new RunStoppedError());
    expect(msg).toBe("This check was stopped.");
    expect(msg).not.toMatch(/anthropic|claude|gemini|openai|gpt|failed/i);
  });

  it("a run that is not stopped is unchanged", async () => {
    const { deps } = makeDeps(BRIEF);
    const { sink, emitter, work } = await prepare(deps);
    await stageCheckBatch(emitter, work, { ...deps, stopped: () => false });
    expect(ofType(sink.events, "badge_assigned").length).toBeGreaterThan(0);
  });
});

describe("treatment store failures (R33)", () => {
  it("a store that throws on get and set falls back to a live search and never fails a check", async () => {
    const { deps, sources } = makeDeps(BRIEF);
    const broken = {
      async get(): Promise<undefined> {
        throw new Error("store down");
      },
      async set(): Promise<void> {
        throw new Error("store down");
      },
    };
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink]);
    const found = await stageFind(emitter, BRIEF, deps);
    const lookups = await stageLookUp(emitter, BRIEF, found, deps);
    const work = citationWork(found, lookups, deps.maxCitations);
    const { pendingTreatment } = await stageCheckBatch(emitter, work, deps, createRunMemo(broken));
    expect(pendingTreatment).toEqual([]);
    expect(checks(sink.events, "c0").treatment!.outcome).toBe("pass");
    expect(badgeOf(sink.events, "c0")).toBe("verified");
    expect(sources.calls.some((c) => c.includes(`${SEARCH_URL}?`))).toBe(true);
  });
});

describe("fix round 1", () => {
  it("a run's memo dies with the run: a CAP outage in one run doesn't leak into the next", async () => {
    let capDown = true;
    const { deps, sources } = makeDeps(BRIEF, {
      fetch: (url) =>
        capDown && (url === CAP_BROWN_HTML || url.startsWith(CL_OPINIONS_URL))
          ? new Response("busy", { status: 503 })
          : undefined,
    });
    const first = await run(deps);
    expect(checks(first, "c0").quote_fidelity!.reason).toBe(OPINION_UNAVAILABLE_COPY);
    expect(badgeOf(first, "c0")).toBe("caution");

    capDown = false;
    const before = sources.calls.filter((c) => c.endsWith(CAP_BROWN_HTML)).length;
    const second = await run(deps);
    expect(sources.calls.filter((c) => c.endsWith(CAP_BROWN_HTML)).length).toBe(before + 1);
    expect(badgeOf(second, "c0")).toBe("verified");
  });

  it("a case citation with no lookup outcome is never dropped: existence uncertain, the rest skipped", async () => {
    const { deps } = makeDeps(BRIEF);
    const sink = new MemorySink();
    const emitter = new RunEmitter("r", [sink]);
    const found = await stageFind(emitter, BRIEF, deps);
    const work = citationWork(found, {}, deps.maxCitations);
    expect(work.map((w) => w.lookup)).toEqual([null, null, null]);
    await stageCheckBatch(emitter, work, deps);
    for (const id of ["c0", "c1", "c2"]) {
      const c = checks(sink.events, id);
      expect(c.existence).toMatchObject({
        outcome: "uncertain",
        reason: "The case lookup didn't finish",
      });
      for (const kind of SIX.slice(1)) {
        expect(c[kind]).toMatchObject({
          outcome: "out_of_coverage",
          reason: "Skipped because the case couldn't be confirmed",
        });
      }
      expect(badgeOf(sink.events, id)).toBe("caution");
    }
  });

  it("stops starting citations after one throws a BrainError", async () => {
    const quotes: string[] = [];
    const { deps } = makeDeps(LONG, {
      raws: LONG_RAWS,
      verify: {
        async matchQuote(quote, pages, text) {
          quotes.push(quote);
          if (quote === REAL_QUOTE) throw new BrainError("verifier misconfigured", "config");
          return stubMatchQuote(quote, pages, text);
        },
      },
    });
    const emitter = new RunEmitter("r", [new MemorySink()]);
    const found = await stageFind(emitter, LONG, deps);
    const lookups = await stageLookUp(emitter, LONG, found, deps);
    const all = citationWork(found, lookups, deps.maxCitations);
    const byId = (id: string) => all.find((w) => w.citation.id === id)!;
    // Four Brown citations fill the slots (slow: each reads the opinion and waits on the models); a fifth,
    // a copy of c3 under another id, waits for a slot.
    const fifth = { ...byId("c3"), citation: { ...byId("c3").citation, id: "c6" } };
    const work = [byId("c0"), byId("c2"), byId("c3"), byId("c5"), fifth];
    await expect(stageCheckBatch(emitter, work, deps)).rejects.toBeInstanceOf(BrainError);
    // Let the citations already running finish; nothing new may start meanwhile.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(quotes).toEqual(expect.arrayContaining([REAL_QUOTE, MISQUOTE, Q2, Q3]));
    // The fifth never started: Q2 was matched once, for c3 only.
    expect(quotes.filter((q) => q === Q2)).toHaveLength(1);
  });

  it("a BrainError escaping a check fails the run with a public message", async () => {
    const { deps } = makeDeps(BRIEF, {
      verify: {
        async matchQuote() {
          throw new BrainError("claude-opus-5-5 key missing", "config");
        },
      },
    });
    const events = await run(deps);
    expect(events.at(-1)).toMatchObject({
      type: "run_failed",
      error: "Spector is not fully configured yet.",
    });
    expect(JSON.stringify(events)).not.toMatch(/claude|opus/i);
  });

  it("records the mode on run_started when the run has one", async () => {
    const { deps } = makeDeps(BRIEF, { mode: "thorough", spectorModel: "anton-3" });
    const events = await run(deps);
    expect(ofType(events, "run_started")).toEqual([
      expect.objectContaining({ mode: "thorough", spectorModel: "anton-3" }),
    ]);
  });

  it("validates the run's limits before run_started", async () => {
    for (const maxCitations of [0, -1, 1.5, 151, Number.NaN]) {
      const { deps } = makeDeps(BRIEF, { maxCitations });
      const sink = new MemorySink();
      await expect(run(deps, BRIEF, [sink])).rejects.toMatchObject({
        name: "BrainError",
        code: "config",
      });
      expect(sink.events).toEqual([]);
    }
    const { deps } = makeDeps(BRIEF, { treatmentWaitCapSeconds: -1 });
    await expect(run(deps)).rejects.toMatchObject({ code: "config" });
    expect(validateCiteCheckDeps({ maxCitations: 1 }, {})).toEqual({
      treatmentWaitCapSeconds: 600,
    });
    expect(validateCiteCheckDeps({ maxCitations: 150 }, {})).toEqual({
      treatmentWaitCapSeconds: 600,
    });
  });

  it("parses SPECTOR_TREATMENT_WAIT_CAP_SECONDS", () => {
    const env = (v?: string) => ({ SPECTOR_TREATMENT_WAIT_CAP_SECONDS: v });
    expect(treatmentWaitCapSeconds({}, {})).toBe(600);
    expect(treatmentWaitCapSeconds({}, env(""))).toBe(600);
    expect(treatmentWaitCapSeconds({}, env("30"))).toBe(30);
    expect(treatmentWaitCapSeconds({}, env(" 45 "))).toBe(45);
    expect(treatmentWaitCapSeconds({}, env("0"))).toBe(0);
    expect(() => treatmentWaitCapSeconds({}, env("-1"))).toThrow(BrainError);
    expect(() => treatmentWaitCapSeconds({}, env("soon"))).toThrow(BrainError);
    // The deps value wins over the environment.
    expect(treatmentWaitCapSeconds({ treatmentWaitCapSeconds: 5 }, env("30"))).toBe(5);
  });

  it("a misquote's nearest passage never gives the pin cite a page", async () => {
    const { deps } = makeDeps(BRIEF, {
      verify: {
        async matchQuote(quote, pages, text) {
          if (quote === MISQUOTE) {
            return {
              status: "mismatch",
              similarity: 0.6,
              page: 496,
              endPage: 496,
              matchedText: "segregation is",
              diff: "-x+y",
            };
          }
          return stubMatchQuote(quote, pages, text);
        },
      },
    });
    const events = await run(deps);
    const c = checks(events, "c2");
    expect(c.quote_fidelity!.outcome).toBe("fail");
    expect(c.pin_cite).toMatchObject({
      outcome: "uncertain",
      reason: "Couldn't locate the quote to check it sits on the pin page",
    });
    expect(c.pin_cite!.reason).not.toContain("496");
    expect(ofType(events, "passage_matched").map((e) => e.citationId)).toEqual(["c0"]);
  });

  it("more than four case citations: two batch stages, continuous seqs, one opinion fetch", async () => {
    const { deps, sources } = makeDeps(LONG, { raws: LONG_RAWS });
    const events = await run(deps, LONG);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
    expect(events.at(-1)!.type).toBe("run_completed");
    expect(
      Object.fromEntries(ofType(events, "badge_assigned").map((e) => [e.citationId, e.badge])),
    ).toEqual({
      c0: "verified",
      c1: "unverified",
      c2: "unverified",
      c3: "verified",
      c4: "unverified",
      c5: "verified",
    });
    // c5, in the second batch, reused the opinion and treatment fetched for c0 in the first.
    expect(sources.calls.filter((c) => c.endsWith(CAP_BROWN_HTML))).toHaveLength(1);
    expect(sources.calls.filter((c) => c.includes("/search/"))).toHaveLength(2);
    // The second batch starts only after the first batch's last badge.
    const seqOf = (id: string, type: RunEvent["type"]) =>
      events.find((e) => e.type === type && "citationId" in e && e.citationId === id)!.seq;
    expect(seqOf("c4", "check_completed")).toBeGreaterThan(seqOf("c3", "badge_assigned"));
  });

  it("two wait rounds: still throttled after the first wait, final attempt at the deadline", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-04T12:00:00Z") });
    const start = Date.now();
    const searchedAt: number[] = [];
    const { deps } = makeDeps(BRIEF, {
      treatmentWaitCapSeconds: 90,
      fetch: (url) => {
        if (!url.startsWith(`${SEARCH_URL}?`)) return undefined;
        searchedAt.push(Date.now() - start);
        return new Response(
          JSON.stringify({ wait_until: new Date(Date.now() + 60_000).toISOString() }),
          {
            status: 429,
          },
        );
      },
    });
    const done = run(deps);
    await vi.advanceTimersByTimeAsync(200_000);
    const events = await done;
    // First try, the retry at retryAt (60s), then the final attempt at the 90s deadline.
    expect(searchedAt).toEqual([0, 60_000, 90_000]);
    expect(checks(events, "c0").treatment).toMatchObject({
      outcome: "out_of_coverage",
      reason: "Treatment couldn't be checked: the case database asked us to slow down",
    });
    expect(
      ofType(events, "check_completed").filter(
        (e) => e.kind === "treatment" && e.citationId === "c0",
      ),
    ).toHaveLength(1);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i));
  });
});

describe("the run's treatment cap", () => {
  const found = (sourceId: string, over: Record<string, unknown> = {}) =>
    ({
      kind: "found",
      case: { sourceId, federal: true, courtId: "ca9", clusterId: 1, citations: [], ...over },
    }) as never;

  it("gives treatment to the first N distinct cases by position; a short form shares its case's place", () => {
    const raws = [
      { id: "a", authorityKind: "case", resolvesTo: null },
      { id: "b", authorityKind: "case", resolvesTo: null },
      { id: "a2", authorityKind: "case", resolvesTo: "a" },
      { id: "c", authorityKind: "case", resolvesTo: null },
    ] as never[];
    const lookups = { a: found("cl:1"), b: found("cl:2"), a2: found("cl:1"), c: found("cl:3") };
    const work = citationWork(raws, lookups, 150, 2);
    expect(work.map((w) => w.treatmentCap)).toEqual([undefined, undefined, undefined, 2]);
    expect(
      citationWork(raws, lookups, 150).filter((w) => w.treatmentCap !== undefined),
    ).toHaveLength(0);
    expect(DEFAULT_TREATMENT_MAX_CASES).toBe(3);
  });

  it("an overruled case at position 4 is capped to the table's verdict; a case that needs no request is never capped", () => {
    const raws = ["a", "b", "c", "p", "s"].map((id) => ({
      id,
      authorityKind: "case",
      resolvesTo: null,
      ...(id === "p" ? { volume: "163", reporter: "U.S.", page: "537" } : {}),
    })) as never[];
    const lookups = {
      a: found("cl:1"),
      b: found("cl:2"),
      c: found("cl:3"),
      p: found("cl:4", { courtId: "scotus", citations: ["163 U.S. 537"] }),
      s: found("cl:9", { federal: false }),
    };
    expect(citationWork(raws, lookups, 150).map((w) => w.treatmentCap)).toEqual([
      undefined,
      undefined,
      undefined,
      3,
      undefined,
    ]);
  });

  it("Plessy at position 4, past the cap, still shows Overruled from the table with no CourtListener request", async () => {
    const PLESSY_HIT = { ...BROWN_HIT, citation: "163 U.S. 537" };
    const text = `${BRIEF} Plessy v. Ferguson, 163 U.S. 537 (1896).`;
    const raws = [
      ...BRIEF_RAWS,
      raw(text, "163 U.S. 537", "Plessy v. Ferguson, 163 U.S. 537 (1896)", {
        id: "c3",
        type: "case",
        volume: "163",
        reporter: "U.S.",
        page: "537",
        year: "1896",
        plaintiff: "Plessy",
        defendant: "Ferguson",
      }),
    ];
    const { deps, sources } = makeDeps(text, {
      raws,
      fetch: (url) =>
        url === LOOKUP_URL
          ? new Response(lookupFor(text, [BROWN_HIT, FAKE_HIT, PLESSY_HIT]))
          : undefined,
    });
    const events = await run({ ...deps, treatmentMaxCases: 0 }, text);
    expect(checks(events, "c3").treatment).toMatchObject({ outcome: "warn" });
    expect(checks(events, "c3").treatment!.reason).toMatch(/^Overruled by /);
    expect(sources.calls.filter((c) => c.includes("/search/"))).toHaveLength(0);
  });

  it("past the cap, treatment says it wasn't checked and why, and makes no treatment request", async () => {
    const { deps, sources } = makeDeps(BRIEF);
    const events = await run({ ...deps, treatmentMaxCases: 0 });
    expect(checks(events, "c0").treatment).toMatchObject({
      outcome: "out_of_coverage",
      reason: treatmentCapCopy(0),
    });
    expect(sources.calls.filter((c) => c.includes("/search/"))).toHaveLength(0);
  });

  it("reads its cap from SPECTOR_TREATMENT_MAX_CASES, and refuses a bad one", () => {
    expect(treatmentCaseCap({}, {})).toBe(3);
    expect(treatmentCaseCap({}, { SPECTOR_TREATMENT_MAX_CASES: "5" })).toBe(5);
    expect(treatmentCaseCap({ treatmentMaxCases: 1 }, { SPECTOR_TREATMENT_MAX_CASES: "5" })).toBe(
      1,
    );
    expect(() => treatmentCaseCap({}, { SPECTOR_TREATMENT_MAX_CASES: "-1" })).toThrow(BrainError);
    expect(() => treatmentCaseCap({}, { SPECTOR_TREATMENT_MAX_CASES: "two" })).toThrow(BrainError);
  });
});
