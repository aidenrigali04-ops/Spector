import { describe, expect, it } from "vitest";
import { AUDITOR_ENV_KEYS } from "@spector/brain";
import { estimateLiveCost } from "./cost";
import { formatPreflight, preflight, type PreflightDeps } from "./preflight";
import type { CiteCheckCase } from "./schema";

const TOKEN = "cl-token-secret";
const kase = (id: string): CiteCheckCase => ({
  id,
  source: "t",
  reviewed: true,
  reviewer: "r",
  labelBasis: "source_record",
  category: "real",
  citation: "347 U.S. 483",
  expectedBadge: "verified",
});
const cases = [kase("a"), kase("b")];

const lookupHit = [{ citation: "347 U.S. 483", normalized_citations: ["347 U.S. 483"], start_index: 0, end_index: 12, status: 200, clusters: [{ id: 1, case_name: "Brown", absolute_url: "/x/", date_filed: "1954-05-17", docket_id: 1, citations: [] }] }];
const capVolume = [
  {
    id: 1,
    name: "Brown v. Board of Education",
    name_abbreviation: "Brown v. Board",
    decision_date: "1954-05-17",
    first_page: "483",
    last_page: "496",
    file_name: "0483-01",
    citations: [{ type: "official", cite: "347 U.S. 483" }],
    court: { name: "Supreme Court of the United States", name_abbreviation: "U.S." },
    jurisdiction: { name: "U.S.", name_long: "United States" },
  },
];

function deps(over: Partial<PreflightDeps> = {}): PreflightDeps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    env: { COURTLISTENER_API_TOKEN: TOKEN },
    anthropic: async () => ({ ok: true, detail: "the key is accepted" }),
    gemini: async () => ({ ok: true, detail: "the key is accepted" }),
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? "GET"} ${url} ${JSON.stringify(init?.headers ?? {})}`);
      if (url.includes("citation-lookup")) return Response.json(lookupHit);
      if (url.includes("static.case.law")) return Response.json(capVolume);
      return new Response(null, { status: 404 });
    }) as typeof fetch,
    verifyHealthy: async () => true,
    ledgerStatus: async () => ({ initialized: true, damaged: null, storedCapUsd: 35, envCapUsd: 35, capUsd: 35, spentUsd: 5, reservedUsd: 0, remainingUsd: 30 }),
    ...over,
  };
}

describe("preflight", () => {
  it("passes every line when everything answers, and asks each source for 347 U.S. 483 with its token", async () => {
    const d = deps();
    const r = await preflight(cases, d);
    expect(r.lines.map((l) => [l.name, l.ok])).toEqual([
      ["Anthropic credentials", true],
      ["Gemini credentials", true],
      ["CourtListener", true],
      ["Caselaw Access Project", true],
      ["Reader service", true],
      ["Spend ledger", true],
      ["Sample estimate", true],
    ]);
    expect(r.ok).toBe(true);
    expect(d.calls.find((c) => c.includes("citation-lookup"))).toContain(`Token ${TOKEN}`);
    expect(d.calls.some((c) => c.includes("static.case.law/us/347/"))).toBe(true);
    expect(r.lines.find((l) => l.name === "Spend ledger")!.detail).toMatch(/effective cap \$35\.00.*\$30\.00 remaining/);
    // The retry cap is stated, with the high estimate of every allowed try: an estimate, never a bound.
    const estimate = r.lines.find((l) => l.name === "Sample estimate")!.detail;
    expect(estimate).toMatch(/up to 2 retries per case, on resume only.*all 3 tries of these cases: high estimate \$/);
    expect(estimate).not.toMatch(/at most/);
    expect(estimate).toMatch(/the spend ledger's cap is what limits spend; a run stops partway if the cap is reached/i);
    expect(estimate).toMatch(/leaves \$\d+\.\d\d of headroom/);
  });

  it("never prints a token, and fails a source with no token without asking it", async () => {
    const d = deps({ env: {} });
    const r = await preflight(cases, d);
    const cl = r.lines.find((l) => l.name === "CourtListener")!;
    expect(cl).toMatchObject({ ok: false });
    expect(cl.detail).toMatch(/token is not set/);
    expect(d.calls.some((c) => c.includes("citation-lookup"))).toBe(false);
    expect(r.ok).toBe(false);
    expect(formatPreflight(r.lines)).not.toContain(TOKEN);
    expect(formatPreflight((await preflight(cases, deps())).lines)).not.toContain(TOKEN);
  });

  it("refuses with the numbers when the high estimate does not fit in what remains", async () => {
    const high = estimateLiveCost(cases, "high").usd;
    const remaining = high / 2;
    const r = await preflight(cases, deps({ ledgerStatus: async () => ({ initialized: true, damaged: null, storedCapUsd: 35, envCapUsd: 35, capUsd: 35, spentUsd: 35 - remaining, reservedUsd: 0, remainingUsd: remaining }) }));
    const line = r.lines.find((l) => l.name === "Sample estimate")!;
    expect(line.ok).toBe(false);
    expect(line.detail).toContain(`$${high.toFixed(2)}`);
    expect(line.detail).toContain(`$${remaining.toFixed(2)}`);
    expect(r.ok).toBe(false);
  });

  it("fails unless the high estimate leaves at least $5 of headroom under what remains, and prints the headroom", async () => {
    const high = estimateLiveCost(cases, "high").usd;
    const status = (remaining: number) => async () => ({ initialized: true, damaged: null, storedCapUsd: 35, envCapUsd: 35, capUsd: 35, spentUsd: 35 - remaining, reservedUsd: 0, remainingUsd: remaining });
    const tight = (await preflight(cases, deps({ ledgerStatus: status(high + 4.99) }))).lines.find((l) => l.name === "Sample estimate")!;
    expect(tight.ok).toBe(false);
    expect(tight.detail).toContain("leaves $4.99 of headroom");
    expect(tight.detail).toMatch(/at least \$5\.00/);
    const enough = (await preflight(cases, deps({ ledgerStatus: status(high + 5) }))).lines.find((l) => l.name === "Sample estimate")!;
    expect(enough.ok).toBe(true);
    expect(enough.detail).toContain("leaves $5.00 of headroom");
  });

  it("fails the ledger line on a missing, damaged or uncapped ledger", async () => {
    const base = { storedCapUsd: null, envCapUsd: null, capUsd: null, spentUsd: 0, reservedUsd: 0, remainingUsd: 0 };
    for (const s of [
      { ...base, initialized: false, damaged: null },
      { ...base, initialized: true, damaged: "The spend ledger is not valid JSON" },
      { ...base, initialized: true, damaged: null, storedCapUsd: 35 },
    ]) {
      const r = await preflight(cases, deps({ ledgerStatus: async () => s }));
      expect(r.lines.find((l) => l.name === "Spend ledger")!.ok).toBe(false);
      expect(r.lines.find((l) => l.name === "Sample estimate")!.ok).toBe(false);
    }
  });

  it("does not ask the second family's key anything under the auditor stand-in, and says it is a test configuration", async () => {
    let asked = 0;
    const d = deps({ gemini: async () => { asked += 1; return { ok: false, detail: "refused" }; } });
    const r = await preflight(cases, { ...d, env: { ...d.env, SPECTOR_AUDITOR_STAND_IN: "same-family" } });
    expect(r.lines.find((l) => l.name === "Gemini credentials")).toMatchObject({ ok: true, detail: expect.stringContaining("not used") });
    expect(asked).toBe(0);
  });

  it("does not ask the second family's key anything while the auditor runs on the first family (2026-12-08)", async () => {
    expect(AUDITOR_ENV_KEYS).toEqual([]);
    let asked = 0;
    const r = await preflight(cases, deps({ gemini: async () => { asked += 1; return { ok: false, detail: "refused" }; } }));
    expect(r.lines.find((l) => l.name === "Gemini credentials")).toMatchObject({ ok: true, detail: "not used: the auditor runs on the first family" });
    expect(asked).toBe(0);
  });

  it("fails a check that throws instead of crashing, and reports the reader and credentials as given", async () => {
    const r = await preflight(cases, deps({ verifyHealthy: async () => false, anthropic: async () => { throw new Error("boom"); } }));
    expect(r.lines.find((l) => l.name === "Reader service")!.ok).toBe(false);
    expect(r.lines.find((l) => l.name === "Anthropic credentials")).toMatchObject({ ok: false, detail: "the check failed (Error)" });
    expect(formatPreflight(r.lines)).toMatch(/^FAIL {2}Reader service: /m);
  });
});
