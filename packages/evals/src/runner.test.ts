import { gzipSync } from "node:zlib";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ClaimAudit, FIXED_ROLES, publicErrorMessage, SpendCapReached, SpendLedger } from "@spector/brain";
import { z } from "zod";
import type { RunEvent, RunEventInput } from "@spector/core";
import { describe, expect, it } from "vitest";
import { estimateCheckCost, estimateLiveCost, liveRunAllowed, spendStopBefore } from "./cost";
import { buildReport, exitDecision, renderMarkdown } from "./report";
import { FixtureFetch, type FixtureStore } from "./fixture-fetch";
import { FixtureModel } from "./fixture-model";
import { outcomeFor, runCases } from "./runner";
import type { CiteCheckCase } from "./schema";

const CITE = "Brown v. Board of Education, 347 U.S. 483 (1954)";

const kase = (over: Partial<CiteCheckCase> = {}): CiteCheckCase => ({
  id: "real-brown",
  source: "test",
  reviewed: true,
  category: "real",
  labelBasis: "source_record",
  citation: CITE,
  expectedBadge: "verified",
  ...over,
});

let seq = 0;
const ev = (e: RunEventInput): RunEvent => ({ ...e, runId: "r", seq: seq++, at: "2026-12-05T00:00:00.000Z" }) as RunEvent;
const extracted = (id: string, authorityKind: "case" | "statute" = "case") =>
  ev({ type: "citation_extracted", citationId: id, rawText: CITE, authorityKind });
const badge = (id: string, b: "verified" | "caution" | "unverified" | "out_of_coverage") =>
  ev({ type: "badge_assigned", citationId: id, badge: b });

describe("outcomeFor", () => {
  it("takes the badge of the brief's case citation", () => {
    const events = [extracted("c0"), badge("c0", "caution"), ev({ type: "run_completed", durationMs: 1 })];
    expect(outcomeFor(kase(), events)).toMatchObject({ actualBadge: "caution", counted: true, provisional: false });
  });

  it("reports a brief in which no case citation was found as not extracted, never as a badge it didn't get", () => {
    const events = [extracted("c0", "statute"), badge("c0", "out_of_coverage"), ev({ type: "run_completed", durationMs: 1 })];
    expect(outcomeFor(kase(), events)).toMatchObject({ actualBadge: "out_of_coverage", notExtracted: true });
  });

  it("reports a failed run as an error", () => {
    const out = outcomeFor(kase(), [ev({ type: "run_failed", error: "Something went wrong." })]);
    expect(out.error).toBe("Something went wrong.");
  });

  it("shows a fabricated brief as green when any case citation in it is green", () => {
    const events = [extracted("c0"), extracted("c1"), badge("c0", "unverified"), badge("c1", "verified")];
    expect(outcomeFor(kase({ category: "fabricated", expectedBadge: "unverified" }), events).actualBadge).toBe("verified");
  });

  it("marks a misquote's diff correct only when the matched passage holds the opinion's original word", () => {
    const misquote = kase({
      category: "misquote",
      labelBasis: "constructed",
      quotedText: "Separate educational facilities are plainly unequal",
      construction: {
        method: "one-word-change",
        originalQuote: "Separate educational facilities are inherently unequal",
        changedWord: { from: "inherently", to: "plainly" },
      },
    });
    const quote = (evidenceText: string) =>
      ev({ type: "check_completed", citationId: "c0", kind: "quote_fidelity", outcome: "fail", reason: "x", evidenceText });
    const right = [extracted("c0"), quote("Separate educational facilities are inherently unequal."), badge("c0", "unverified")];
    const wrong = [extracted("c0"), quote("Some other passage entirely."), badge("c0", "unverified")];
    // The changed word is there, but the passage stops short of the original's words: the diff would be wrong.
    const cut = [extracted("c0"), quote("Separate educational facilities are inherently"), badge("c0", "unverified")];
    expect(outcomeFor(misquote, right).diffCorrect).toBe(true);
    expect(outcomeFor(misquote, wrong).diffCorrect).toBe(false);
    expect(outcomeFor(misquote, cut).diffCorrect).toBe(false);
  });

  it("marks support cases without a human label provisional, not counted", () => {
    const c = kase({ category: "unsupported_proposition", labelBasis: "constructed", expectedBadge: "unverified" });
    expect(outcomeFor(c, [extracted("c0"), badge("c0", "unverified")])).toMatchObject({ counted: false, provisional: true });
  });
});

describe("runCases", () => {
  it("runs each case's brief through the pipeline, in case order", async () => {
    const seen: string[] = [];
    const cases = [kase({ id: "a" }), kase({ id: "b", quotedText: "inherently unequal" })];
    const outcomes = await runCases(cases, "fixtures", {
      fixtures: { get: () => undefined, lookupHits: new Map() },
      verify: { extract: async () => [], documentText: async () => ({ text: "", kind: "", warnings: [] }), matchQuote: async () => { throw new Error(); } },
      concurrency: 2,
      run: async (input) => {
        seen.push(input.text);
        return [extracted("c0"), badge("c0", input.text.includes('"') ? "caution" : "verified")];
      },
    });
    expect(outcomes.map((o) => [o.caseId, o.actualBadge])).toEqual([
      ["a", "verified"],
      ["b", "caution"],
    ]);
    expect(seen).toContain(`"inherently unequal" ${CITE}.`);
  });

  it("records a pipeline that throws as an error outcome", async () => {
    const [out] = await runCases([kase()], "fixtures", {
      fixtures: { get: () => undefined, lookupHits: new Map() },
      verify: { extract: async () => [], documentText: async () => ({ text: "", kind: "", warnings: [] }), matchQuote: async () => { throw new Error(); } },
      run: async () => {
        throw new Error("boom");
      },
    });
    expect(out?.error).toMatch(/boom/);
  });
});

describe("FixtureFetch", () => {
  const store: FixtureStore = {
    get: (url) =>
      url === "https://static.case.law/us/347/CasesMetadata.json"
        ? { status: 200, body: gzipSync(Buffer.from('[{"id":1}]')) }
        : url === "https://static.case.law/zz/1/CasesMetadata.json"
          ? { status: 404 }
          : undefined,
    lookupHits: new Map([
      [
        "347 U.S. 483",
        { citation: "347 U.S. 483", normalized_citations: ["347 U.S. 483"], start_index: 0, end_index: 12, status: 200, clusters: [{ id: 105221 }] },
      ],
      ["47 U.S. 48", { citation: "47 U.S. 48", normalized_citations: [], start_index: 0, end_index: 10, status: 404, clusters: [] }],
    ]),
  };

  it("serves recorded responses, and a recorded 404 as a 404", async () => {
    const f = new FixtureFetch(store);
    const ok = await f.fetch("https://static.case.law/us/347/CasesMetadata.json");
    expect(await ok.json()).toEqual([{ id: 1 }]);
    expect((await f.fetch("https://static.case.law/zz/1/CasesMetadata.json")).status).toBe(404);
  });

  it("answers an unrecorded request as unavailable (503) and remembers it, never as not found", async () => {
    const f = new FixtureFetch(store);
    expect((await f.fetch("https://www.courtlistener.com/api/rest/v4/search/?q=x")).status).toBe(503);
    expect(f.misses).toEqual(["GET https://www.courtlistener.com/api/rest/v4/search/?q=x"]);
  });

  it("composes a citation lookup from per-citation hits, at the offsets in the text sent", async () => {
    const f = new FixtureFetch(store);
    const text = `A point. ${CITE}. Also 1347 U.S. 4830.`;
    const res = await f.fetch("https://www.courtlistener.com/api/rest/v4/citation-lookup/", {
      method: "POST",
      body: new URLSearchParams({ text }).toString(),
    });
    const hits = (await res.json()) as Array<{ citation: string; start_index: number; end_index: number; clusters: unknown[] }>;
    expect(hits).toHaveLength(1);
    expect(text.slice(hits[0]!.start_index, hits[0]!.end_index)).toBe("347 U.S. 483");
  });
});

describe("FixtureModel", () => {
  const opinion = "The Court held that. Separate educational facilities are inherently unequal. More text.";
  const supportRequest = {
    binding: FIXED_ROLES.auditor,
    system: [],
    user: `<citation claim_id="c0">Brown</citation>\n<proposition>p</proposition>\n<opinion id="cap:1:full">\n${opinion}\n</opinion>\nReview.`,
    schema: ClaimAudit,
  };

  it("answers support per the case's construction, quoting the opinion's own sentence", async () => {
    const model = new FixtureModel(
      kase({ construction: { method: "random-cap-case", supportingText: "Separate educational facilities are inherently unequal." } }),
    );
    const { data } = await model.generate(supportRequest);
    expect(data).toMatchObject({ claimId: "c0", verdict: "supported", supportingQuote: "Separate educational facilities are inherently unequal." });
  });

  it("answers unsupported for an unsupported-proposition case", async () => {
    const model = new FixtureModel(kase({ category: "unsupported_proposition", labelBasis: "constructed" }));
    expect((await model.generate(supportRequest)).data.verdict).toBe("unsupported");
  });

  it("quotes the brief's own words only for the app, and leaves them unplaced when the opinion lacks them", async () => {
    const asking = (words: string) => ({
      ...supportRequest,
      user: supportRequest.user.replace("<proposition>p<", `<proposition>Schools ${words} matter<`),
    });
    const quoteOf = async (model: FixtureModel, words: string) => (await model.generate(asking(words))).data.supportingQuote;
    const app = new FixtureModel(kase(), { quoteTheBrief: true });
    expect(await quoteOf(app, '"are inherently  unequal"')).toBe("are inherently unequal");
    expect(await quoteOf(app, "“are inherently unequal”")).toBe("are inherently unequal");
    expect(await quoteOf(app, '"are always equal"')).toBe("are always equal");
    expect(await quoteOf(app, "always")).toBe("");
    expect(await quoteOf(new FixtureModel(kase()), '"are inherently unequal"')).toBe("");
  });

  it("labels treatment passages per the overruled table's truth, quoting the passage", async () => {
    const user = '<passage citing_case="A v. B" date="2000-01-01">\nWe cite Plessy. Plessy is overruled. Then more.\n</passage>';
    const req = { binding: FIXED_ROLES.treatmentPassage, system: [], user, schema: z.any() };
    expect((await new FixtureModel(kase()).generate(req)).data).toMatchObject({ label: "neutral", quote: "" });
    const overruled = kase({ category: "negative_treatment", labelBasis: "official_table", expectedBadge: "caution" });
    expect((await new FixtureModel(overruled).generate(req)).data).toMatchObject({ label: "negative", quote: "Plessy is overruled." });
  });
});

describe("live spend cap", () => {
  const verify = {
    extract: async () => [],
    documentText: async () => ({ text: "", kind: "", warnings: [] }),
    matchQuote: async () => {
      throw new Error();
    },
  };
  const sources = { fetch, cache: { get: async () => undefined, set: async () => undefined } };
  const req = { binding: FIXED_ROLES.treatmentPassage, system: [], user: "", schema: z.any() };

  it("stops cleanly at the spend cap: earlier cases kept, the stopped case unscored, a partial report", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "spend-"));
    const file = join(tmp, "spend.json");
    await new SpendLedger({ file, capUsd: null }).reset({ SPEND_RESET_CONFIRMED: "yes" }, { capUsd: 30 });
    const ledger = new SpendLedger({ file, capUsd: 1 });
    // The live model reserves $0.40 a call through the real ledger: the third call would pass the $1 cap.
    const model = {
      generate: async () => {
        const r = await ledger.reserve("small", 0.4);
        await ledger.settle(r, { key: "small", usd: 0.4, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
        return { data: {} as never, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    const stopped: string[] = [];
    const cases = Array.from({ length: 5 }, (_, i) => kase({ id: `c${i}` }));
    const outcomes = await runCases(cases, "live", {
      verify,
      live: { model, sources },
      concurrency: 1,
      stopped,
      // The real pipeline turns the refusal into run_failed; this stand-in does the same.
      run: async (_input, deps) => {
        try {
          await deps.model.generate(req);
        } catch (err) {
          return [ev({ type: "run_failed", error: publicErrorMessage(err) })];
        }
        return [extracted("c0"), badge("c0", "verified")];
      },
    });
    expect(outcomes.map((o) => o.caseId)).toEqual(["c0", "c1"]);
    expect(outcomes.every((o) => o.error === undefined)).toBe(true);
    expect(stopped[0]).toMatch(/^stopped at the spend cap/);
    expect((await ledger.status()).spentUsd).toBeCloseTo(0.8, 9);

    const report = buildReport({
      outcomes,
      mode: "live",
      generatedAt: "x",
      stoppedEarly: `${stopped[0]}; ${cases.length - outcomes.length} case(s) not run`,
    });
    expect(report.stoppedEarly).toMatch(/stopped at the spend cap.*3 case\(s\) not run/);
    expect(renderMarkdown(report, { sections: [] })).toContain("**Stopped early:** stopped at the spend cap");
    expect(exitDecision(report, null, { enforceGates: true }).code).toBe(1);
  });

  it("stops when the pipeline itself throws a spend refusal", async () => {
    const stopped: string[] = [];
    const outcomes = await runCases([kase({ id: "a" }), kase({ id: "b" })], "live", {
      verify,
      live: { model: { generate: async () => { throw new Error(); } }, sources },
      concurrency: 1,
      stopped,
      run: async () => {
        throw new SpendCapReached("no_cap", "unset");
      },
    });
    expect(outcomes).toEqual([]);
    expect(stopped).toEqual(["stopped at the spend cap (no cap is set)"]);
  });

  it("stops between cases when less than one more case remains under the cap", async () => {
    let remainingUsd = 1;
    const stopped: string[] = [];
    const cases = Array.from({ length: 5 }, (_, i) => kase({ id: `c${i}` }));
    const outcomes = await runCases(cases, "live", {
      verify,
      live: { model: { generate: async () => { throw new Error(); } }, sources },
      concurrency: 1,
      stopBefore: spendStopBefore(() => ({ remainingUsd }), 0.3),
      stopped,
      run: async () => {
        remainingUsd -= 0.3; // each case "spends" 30 cents
        return [extracted("c0"), badge("c0", "verified")];
      },
    });
    expect(outcomes.map((o) => o.caseId)).toEqual(["c0", "c1", "c2"]);
    expect(stopped[0]).toMatch(/^stopped at the spend cap: \$0\.10 remains/);
  });
});

describe("live run guard", () => {
  // Eight cases: each reaching treatment may make up to TREATMENT_CL_REQUESTS CourtListener requests.
  const cases = Array.from({ length: 8 }, (_, i) => kase({ id: `c${i}` }));
  const room = { initialized: true, damaged: null, envCapUsd: 30, capUsd: 30, remainingUsd: 30 };

  it("estimates cost from token estimates and the listed prices, naming tiers, never models", () => {
    const est = estimateLiveCost(cases);
    expect(est.usd).toBeGreaterThan(0);
    // The auditor runs on Sonnet since 2026-12-08, so it is priced at the "mid" tier.
    expect(est.breakdown.map((l) => l.tier)).toEqual(["mid", "top", "mid"]);
    expect(JSON.stringify(est)).not.toMatch(/claude|gemini|opus|sonnet|haiku/i);
  });

  it("refuses without the owner's confirmation, without a cap, or over what remains", () => {
    expect(liveRunAllowed(cases, {}, room).ok).toBe(false);
    expect(liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes" }, room).ok).toBe(true);
    expect(liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes" }, { ...room, envCapUsd: null, capUsd: null, remainingUsd: 0 }).ok).toBe(false);
    expect(liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes" }, { ...room, remainingUsd: 0.0001 }).ok).toBe(false);
    const missing = liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes" }, { ...room, initialized: false, capUsd: null, remainingUsd: 0 });
    expect(missing.ok).toBe(false);
    expect(missing.reasons.join(" ")).toMatch(/spend:reset --cap/);
    const damaged = liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes" }, { ...room, damaged: "The spend ledger is damaged or unusable: x" });
    expect(damaged.ok).toBe(false);
    expect(damaged.reasons.join(" ")).toMatch(/damaged/);
    expect(liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "yes", EVALS_LIVE_BUDGET_USD: "0.0001" }, room).ok).toBe(false);
    expect(liveRunAllowed(cases, { EVALS_LIVE_CONFIRMED: "true" }, room).ok).toBe(false);
  });
});

describe("estimate scenarios", () => {
  const cases = [
    ...Array.from({ length: 6 }, (_, i) => kase({ id: `r${i}` })),
    ...Array.from({ length: 2 }, (_, i) => kase({ id: `u${i}`, category: "unsupported_proposition", labelBasis: "constructed" })),
    ...Array.from({ length: 2 }, (_, i) => kase({ id: `f${i}`, category: "fabricated", expectedBadge: "unverified" })),
  ];

  it("high runs the tie-breaker on every case that reaches the models, with 4 times the opinion", () => {
    const low = estimateLiveCost(cases, "low");
    const high = estimateLiveCost(cases, "high");
    const tiebreak = (e: typeof low) => e.breakdown.find((l) => l.role === "support tie-breaker")!;
    expect(tiebreak(low).calls).toBe(2 + 2);
    expect(tiebreak(high).calls).toBe(8);
    expect(high.breakdown[0]!.inputTokens).toBe(4 * low.breakdown[0]!.inputTokens);
    expect(high.usd).toBeGreaterThan(3 * low.usd);
  });

  it("a quick check's high figure assumes the auditor calls nothing supported", () => {
    const calls = (e: ReturnType<typeof estimateCheckCost>) => e.breakdown.find((l) => l.role === "support tie-breaker")!.calls;
    expect(calls(estimateCheckCost(20, "quick", "low"))).toBe(10);
    expect(calls(estimateCheckCost(20, "quick", "high"))).toBe(20);
    expect(calls(estimateCheckCost(20, "thorough", "low"))).toBe(20);
  });
});

describe("runCases hooks for saved live runs", () => {
  const verify = {
    extract: async () => [],
    documentText: async () => ({ text: "", kind: "", warnings: [] }),
    matchQuote: async () => {
      throw new Error();
    },
  };
  const sources = { fetch, cache: { get: async () => undefined, set: async () => undefined } };
  const req = { binding: FIXED_ROLES.treatmentPassage, system: [], user: "", schema: z.any() };
  const ok = { data: {} as never, usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 }, servedByFallback: false };

  it("hands each finished case, its events and timing to onCase, through the wrapped model", async () => {
    const seen: string[] = [];
    const wrapped: string[] = [];
    await runCases([kase({ id: "a" }), kase({ id: "b" })], "live", {
      verify,
      live: { model: { generate: async () => ok }, sources },
      concurrency: 1,
      wrapModel: (c, inner) => ({
        generate: (r) => {
          wrapped.push(c.id);
          return inner.generate(r);
        },
      }),
      onCase: ({ kase: c, outcome, events, ms }) => {
        seen.push(`${c.id}:${outcome.actualBadge}:${events.length}:${ms >= 0}`);
      },
      run: async (_input, deps) => {
        await deps.model.generate(req);
        return [extracted("c0"), badge("c0", "verified")];
      },
    });
    expect(wrapped).toEqual(["a", "b"]);
    expect(seen).toEqual(["a:verified:2:true", "b:verified:2:true"]);
  });

  it("never hands a case stopped at the cap to onCase", async () => {
    const seen: string[] = [];
    const stopped: string[] = [];
    await runCases([kase({ id: "a" })], "live", {
      verify,
      live: { model: { generate: async () => { throw new SpendCapReached("cap_reached", "x"); } }, sources },
      stopped,
      onCase: ({ kase: c }) => {
        seen.push(c.id);
      },
      run: async (_input, deps) => {
        await deps.model.generate(req);
        return [];
      },
    });
    expect(seen).toEqual([]);
    expect(stopped).toHaveLength(1);
  });

  it("answers fixture-mode models from modelFor when given (a recorded live run replayed)", async () => {
    const used: string[] = [];
    await runCases([kase({ id: "a" })], "fixtures", {
      verify,
      fixtures: { get: () => undefined, lookupHits: new Map() },
      modelFor: (c) => ({
        generate: async () => {
          used.push(c.id);
          return ok;
        },
      }),
      run: async (_input, deps) => {
        await deps.model.generate(req);
        return [];
      },
    });
    expect(used).toEqual(["a"]);
  });
});
