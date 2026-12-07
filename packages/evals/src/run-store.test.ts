import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnthropicModel, FIXED_ROLES, SpendLedger } from "@spector/brain";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FixtureFetch, loadFixtureStore } from "./fixture-fetch";
import { casesHash, collectIssues, MAX_RATE_LIMIT_WAITS, meteredModel, observedVerify, ObservedLedger, RecordedModel, RunFolder, SourceRecorder, stageOf, writeAtomic, type RecordedCall } from "./run-store";
import { existsSync, readdirSync } from "node:fs";
import type { CaseRecord } from "./live-report";

const tmp = () => mkdtempSync(join(tmpdir(), "runs-"));

const record = (caseId: string, scored = true, usd = 0): CaseRecord =>
  ({ caseId, category: "real", expectedBadge: "verified", actualBadge: "verified", scored, usd }) as unknown as CaseRecord;

describe("RunFolder", () => {
  it("keeps the sample, appends each finished case, and on resume lists only what is left", () => {
    const root = tmp();
    const run = RunFolder.create(root, { runId: "r1", caseIds: ["a", "b", "c"], selection: { sample: 3, balanced: true, seed: "s" }, today: "2026-12-06" });
    run.append(record("a"));
    const again = RunFolder.open(root, "r1");
    expect(again.meta.caseIds).toEqual(["a", "b", "c"]);
    expect(again.finished().map((r) => r.caseId)).toEqual(["a"]);
    expect(again.remaining()).toEqual(["b", "c"]);
  });

  it("keeps what a case stopped mid-way spent, apart from the scored cases", () => {
    const run = RunFolder.create(tmp(), { runId: "r1", caseIds: ["a"], selection: {}, today: "x" });
    run.appendUnfinished({ caseId: "a", reason: "stopped at the spend cap", stages: {}, usd: 0.3 });
    run.appendUnfinished({ caseId: "a", reason: "stopped at the spend cap", stages: {}, usd: 0.2 });
    expect(run.unfinishedUsd()).toBeCloseTo(0.5, 9);
    expect(run.remaining()).toEqual(["a"]);
  });

  it("refuses to create over an existing run and to open a missing one", () => {
    const root = tmp();
    RunFolder.create(root, { runId: "r1", caseIds: [], selection: {}, today: "x" });
    expect(() => RunFolder.create(root, { runId: "r1", caseIds: [], selection: {}, today: "x" })).toThrow(/exists/);
    expect(() => RunFolder.open(root, "nope")).toThrow(/No run/);
  });

  it("ignores a torn last line (a crash mid-write), reports it, and the next record still lands on its own line", () => {
    const root = tmp();
    const run = RunFolder.create(root, { runId: "r1", caseIds: ["a", "b", "c"], selection: {}, today: "x" });
    run.append(record("a"));
    writeFileSync(join(run.dir, "cases.jsonl"), readFileSync(join(run.dir, "cases.jsonl"), "utf8") + '{"caseId":"b"');
    run.append(record("c"));
    const again = RunFolder.open(root, "r1");
    expect(again.finished().map((r) => r.caseId)).toEqual(["a", "c"]);
    expect(again.unreadableLines()).toBe(1);
    expect(again.remaining()).toEqual(["b"]);
  });

  it("keeps a case that was not scored out of the finished ones: resume retries it unless told not to, and its cost stays", () => {
    const run = RunFolder.create(tmp(), { runId: "r1", caseIds: ["a", "b", "c"], selection: {}, today: "x" });
    run.append(record("a"));
    run.append(record("b", false, 0.25));
    expect(run.finished().map((r) => r.caseId)).toEqual(["a"]);
    expect(run.remaining()).toEqual(["b", "c"]);
    expect(run.remaining({ retryErrors: false })).toEqual(["c"]);
    run.append(record("b", false, 0.5));
    expect(run.notScored()).toEqual([expect.objectContaining({ caseId: "b", usd: 0.5 })]);
    expect(run.earlierAttemptsUsd()).toBeCloseTo(0.25, 9);
    run.append(record("b", true, 0.1));
    expect(run.notScored()).toEqual([]);
    expect(run.earlierAttemptsUsd()).toBeCloseTo(0.75, 9);
    expect(run.remaining()).toEqual(["c"]);
  });

  it("lets one process hold a run: a live holder refuses a second, a dead holder's lock is cleared", () => {
    const root = tmp();
    const run = RunFolder.create(root, { runId: "r1", caseIds: [], selection: {}, today: "x" });
    writeFileSync(join(run.dir, "lock"), JSON.stringify({ pid: process.ppid, at: new Date().toISOString() }));
    expect(() => RunFolder.open(root, "r1").lock()).toThrow(/held by process/);
    writeFileSync(join(run.dir, "lock"), JSON.stringify({ pid: 2 ** 22 + 12345, at: new Date().toISOString() }));
    const held = RunFolder.open(root, "r1");
    held.lock();
    expect(JSON.parse(readFileSync(join(run.dir, "lock"), "utf8")).pid).toBe(process.pid);
    held.unlock();
    expect(existsSync(join(run.dir, "lock"))).toBe(false);
  });

  it("refuses a resume when the sample or the dataset changed since the run began", () => {
    const a = { id: "a", citation: "1 U.S. 1" };
    const b = { id: "b", citation: "2 U.S. 2" };
    const run = RunFolder.create(tmp(), { runId: "r1", caseIds: ["a"], selection: {}, today: "x", sampleHash: casesHash([a]), datasetHash: casesHash([a, b]) });
    expect(run.changedSince([a], [a, b])).toBeNull();
    expect(run.changedSince([{ ...a, citation: "1 U.S. 2" }], [a, b])).toMatch(/sample/);
    expect(run.changedSince([a], [a, { ...b, citation: "9 U.S. 9" }])).toMatch(/dataset/);
  });
});

describe("SourceRecorder", () => {
  it("records GETs and citation lookups in the fixture format, so FixtureFetch replays them", async () => {
    const dir = join(tmp(), "sources") + "/";
    const live = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        return Response.json([{ citation: "347 U.S. 483", normalized_citations: ["347 U.S. 483"], start_index: 0, end_index: 12, status: 200, clusters: [{ id: 1 }] }]);
      }
      if (url.endsWith("/missing")) return new Response(null, { status: 404 });
      return Response.json({ hello: url });
    };
    const rec = new SourceRecorder(dir, live as typeof fetch);
    expect(await (await rec.fetch("https://static.case.law/us/347/CasesMetadata.json")).json()).toEqual({
      hello: "https://static.case.law/us/347/CasesMetadata.json",
    });
    await rec.fetch("https://www.courtlistener.com/missing");
    await rec.fetch("https://www.courtlistener.com/api/rest/v4/citation-lookup/", { method: "POST", body: new URLSearchParams({ text: "347 U.S. 483" }).toString() });
    await rec.fetch("https://example.com/x?api_key=secret");
    rec.flush();

    const replay = new FixtureFetch(loadFixtureStore(dir));
    expect(await (await replay.fetch("https://static.case.law/us/347/CasesMetadata.json")).json()).toEqual({
      hello: "https://static.case.law/us/347/CasesMetadata.json",
    });
    expect((await replay.fetch("https://www.courtlistener.com/missing")).status).toBe(404);
    const hits = (await (
      await replay.fetch("https://www.courtlistener.com/api/rest/v4/citation-lookup/", {
        method: "POST",
        body: new URLSearchParams({ text: "See 347 U.S. 483." }).toString(),
      })
    ).json()) as Array<Record<string, unknown>>;
    expect(hits[0]).toMatchObject({ citation: "347 U.S. 483", start_index: 4 });
    // A URL carrying a key is never written to disk.
    expect(readFileSync(`${dir}manifest.json`, "utf8")).not.toContain("secret");
    // A second recorder on the same folder (a resume) keeps what the first saved.
    const resumed = new SourceRecorder(dir, live as typeof fetch);
    resumed.flush();
    expect((await new FixtureFetch(loadFixtureStore(dir)).fetch("https://www.courtlistener.com/missing")).status).toBe(404);
  });
});

describe("writeAtomic", () => {
  it("replaces a file through a temporary file, leaving no temporary behind", () => {
    const dir = tmp();
    writeAtomic(join(dir, "m.json"), "one");
    writeAtomic(join(dir, "m.json"), "two");
    expect(readFileSync(join(dir, "m.json"), "utf8")).toBe("two");
    expect(readdirSync(dir)).toEqual(["m.json"]);
  });
});

describe("outage notes", () => {
  it("notes a source that is down, rate limited or unreachable against the case that asked", async () => {
    const dir = join(tmp(), "sources") + "/";
    const live = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/down")) return new Response("x", { status: 503 });
      if (url.endsWith("/slow")) return new Response("x", { status: 429 });
      if (url.endsWith("/gone")) throw new TypeError("fetch failed");
      return Response.json({});
    }) as typeof fetch;
    const slept: number[] = [];
    const rec = new SourceRecorder(dir, live, { sleep: async (ms) => void slept.push(ms) });
    const { issues } = await collectIssues(async () => {
      await rec.fetch("https://x/ok");
      await rec.fetch("https://x/down");
      await rec.fetch("https://x/slow");
      await rec.fetch("https://x/gone").catch(() => undefined);
    });
    expect(issues).toEqual([
      { text: "a source was unavailable (HTTP 503)", transient: true },
      { text: "a source rate-limited the run (HTTP 429, x)", transient: true },
      { text: "a source did not answer", transient: true },
    ]);
    expect((await collectIssues(async () => rec.fetch("https://x/ok"))).issues).toEqual([]);
    // The limit that was noted outlasted every wait.
    expect(slept.length).toBeGreaterThanOrEqual(MAX_RATE_LIMIT_WAITS);
  });

  it("waits out a source's rate limit and asks again: a limit that clears is not held against the case", async () => {
    const dir = `${mkdtempSync(join(tmpdir(), "spector-wait-"))}/`;
    let calls = 0;
    const expired = AbortSignal.abort();
    const signals: Array<AbortSignal | null | undefined> = [];
    const live = (async (_url: unknown, init?: RequestInit) => {
      calls += 1;
      signals.push(init?.signal);
      if (calls === 1) return Response.json({ error_message: "Too many requests", wait_until: new Date(Date.now() + 30_000).toISOString() }, { status: 429 });
      return Response.json({ ok: true });
    }) as typeof fetch;
    const slept: number[] = [];
    const rec = new SourceRecorder(dir, live, { sleep: async (ms) => void slept.push(ms) });
    const { value, issues } = await collectIssues(async () => rec.fetch("https://y/lookup", { signal: expired }));
    expect(value.status).toBe(200);
    expect(issues).toEqual([]);
    expect(calls).toBe(2);
    // It waited for the time the source named (30s plus a second), not a guess.
    expect(slept).toHaveLength(1);
    expect(slept[0]).toBeGreaterThan(29_000);
    expect(slept[0]).toBeLessThanOrEqual(31_000);
    // The caller's timeout ran out during the wait: the second ask goes out on a fresh one, not the dead one.
    expect(signals[0]).toBe(expired);
    expect(signals[1]).not.toBe(expired);
    expect(signals[1]?.aborted).toBe(false);
  });

  it("notes a model or reader failure, but not a spend refusal (a cap stop is handled apart)", async () => {
    const { BrainError, SpendCapReached } = await import("@spector/brain");
    const req = { binding: FIXED_ROLES.treatmentClassifier, system: [], user: "x", schema: z.any() };
    const failing = meteredModel("c", { generate: async () => { throw new BrainError("x", "provider"); } });
    const capped = meteredModel("c", { generate: async () => { throw new SpendCapReached("cap_reached", "x"); } });
    const overQuota = meteredModel("c", { generate: async () => { throw new BrainError("x", "provider", { cause: Object.assign(new Error("quota"), { status: 429 }) }); } });
    const verify = observedVerify({ extract: async () => { throw new Error("down"); }, documentText: async () => ({ text: "", kind: "", warnings: [] }), matchQuote: async () => [] } as never);
    const { issues } = await collectIssues(async () => {
      await failing.generate(req).catch(() => undefined);
      await capped.generate(req).catch(() => undefined);
      await overQuota.generate(req).catch(() => undefined);
      await verify.extract("t").catch(() => undefined);
    });
    expect(issues).toEqual([
      { text: "the treatment classifier failed (provider)", transient: true },
      { text: "the treatment classifier failed (provider, HTTP 429)", transient: true },
      { text: "the reader service failed", transient: true },
    ]);
    // A refusal or a reader rejection would fail the same way again: noted, but not worth a retry.
    const refusing = meteredModel("c", { generate: async () => { throw new BrainError("x", "refusal"); } });
    const rejected = observedVerify({ extract: async () => { throw Object.assign(new Error("bad"), { name: "VerifyRejectedError" }); }, documentText: async () => ({ text: "", kind: "", warnings: [] }), matchQuote: async () => [] } as never);
    const again = await collectIssues(async () => {
      await refusing.generate(req).catch(() => undefined);
      await rejected.extract("t").catch(() => undefined);
    });
    expect(again.issues).toEqual([
      { text: "the treatment classifier failed (refusal)", transient: false },
      { text: "the reader service rejected the request", transient: false },
    ]);
  });
});

describe("meteredModel and ObservedLedger", () => {
  const schema = z.object({ answer: z.string() });
  const ledgerFile = () => {
    const file = join(tmp(), "spend.json");
    writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [] }));
    return file;
  };

  it("charges each stage what the ledger settled for that case's calls, and records the raw output", async () => {
    const file = ledgerFile();
    const ledger = new ObservedLedger({ file, capUsd: 100 });
    const parse = async () => ({
      stop_reason: "end_turn",
      parsed_output: { answer: "ok" },
      usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, iterations: [] },
    });
    const inner = new AnthropicModel({ beta: { messages: { parse } } } as never, ledger);
    const m = meteredModel("case-1", inner);
    const r = await m.generate({ binding: FIXED_ROLES.treatmentClassifier, system: [], user: "snippet", schema });
    expect(r.data).toEqual({ answer: "ok" });

    const spent = (await new SpendLedger({ file, capUsd: 100 }).status()).spentUsd;
    const stage = m.stages["treatment classifier"]!;
    expect(stage.calls).toBe(1);
    expect(stage.inputTokens).toBe(1000);
    expect(stage.outputTokens).toBe(500);
    expect(stage.usd).toBeCloseTo(spent, 12);
    expect(m.calls).toEqual([expect.objectContaining({ caseId: "case-1", stage: "treatment classifier", data: { answer: "ok" } })]);
  });

  it("names stages by role, never by model", () => {
    expect(stageOf(FIXED_ROLES.auditor)).toBe("support auditor");
    expect(stageOf(FIXED_ROLES.tiebreaker)).toBe("support tie-breaker");
    expect(stageOf(FIXED_ROLES.treatmentClassifier)).toBe("treatment classifier");
  });
});

describe("RecordedModel", () => {
  it("answers each request with what the live run recorded for it, and refuses an unrecorded one", async () => {
    const schema = z.object({ answer: z.string() });
    const req = { binding: FIXED_ROLES.auditor, system: [{ name: "s", text: "s", cache: false }], user: "u", schema };
    const calls: RecordedCall[] = [];
    const m = meteredModel("c", { generate: async () => ({ data: { answer: "live" } as never, usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 }, servedByFallback: false }) });
    await m.generate(req);
    calls.push(...m.calls);
    const replay = new RecordedModel(calls);
    expect((await replay.generate(req)).data).toEqual({ answer: "live" });
    await expect(replay.generate({ ...req, user: "other" })).rejects.toThrow(/no recorded answer/);
  });
});

describe("a saved live run stopped at the cap, then resumed", () => {
  it("keeps every finished case, scores no stopped case, and the resume never re-runs a finished one", async () => {
    const { runCases } = await import("./runner");
    const { caseRecord, liveReport } = await import("./live-report");
    const file = join(tmp(), "spend.json");
    writeFileSync(file, JSON.stringify({ version: 2, capUsd: 1, calls: [], reservations: [], history: [] }));
    const ledger = new ObservedLedger({ file, capUsd: 1 });
    const paidFor: string[] = [];
    let current = "";
    const live = {
      generate: async () => {
        paidFor.push(current);
        const r = await ledger.reserve("small", 0.4);
        await ledger.settle(r, { key: "small", usd: 0.4, inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 });
        return { data: {} as never, usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0 }, servedByFallback: false };
      },
    };
    const mk = (id: string) => ({ id, source: "t", reviewed: true, reviewer: "r", labelBasis: "source_record" as const, category: "real" as const, citation: "347 U.S. 483", expectedBadge: "verified" as const });
    const sample = ["a", "b", "c", "d"].map(mk);
    const root = tmp();
    const run = RunFolder.create(root, { runId: "r", caseIds: sample.map((c) => c.id), selection: {}, today: "2026-12-06" });
    const verify = { extract: async () => [], documentText: async () => ({ text: "", kind: "", warnings: [] }), matchQuote: async () => { throw new Error(); } };
    const sources = { fetch, cache: { get: async () => undefined, set: async () => undefined } };
    const req = { binding: FIXED_ROLES.treatmentClassifier, system: [], user: "x", schema: z.any() };
    const ev = (e: Record<string, unknown>) => ({ runId: "r", seq: 0, at: "x", ...e }) as never;

    const go = async (cases: typeof sample) => {
      const meters = new Map<string, ReturnType<typeof meteredModel>>();
      const stopped: string[] = [];
      await runCases(cases, "live", {
        verify,
        live: { model: live, sources },
        concurrency: 1,
        stopped,
        wrapModel: (c, inner) => {
          const m = meteredModel(c.id, inner);
          meters.set(c.id, m);
          return m;
        },
        onCase: ({ kase, outcome, events, startedAt, ms }) => {
          run.appendModelCalls(meters.get(kase.id)!.calls);
          run.append(caseRecord({ kase, outcome, events, stages: meters.get(kase.id)!.stages, startedAt, ms }));
        },
        run: async (input, deps) => {
          current = input.runId;
          try {
            await deps.model.generate(req);
          } catch {
            return [ev({ type: "run_failed", error: "stopped" })];
          }
          return [ev({ type: "citation_extracted", citationId: "c0", rawText: "x", authorityKind: "case" }), ev({ type: "badge_assigned", citationId: "c0", badge: "verified" })];
        },
      });
      return stopped;
    };

    const stopped = await go(sample);
    expect(stopped[0]).toMatch(/spend cap/);
    expect(run.finished().map((r) => r.caseId)).toEqual(["a", "b"]);
    expect(run.finished()[0]!.usd).toBeCloseTo(0.4, 9);
    const partial = liveReport({ runId: "r", records: run.finished(), sample, stoppedReason: stopped[0]! });
    expect(partial).toMatchObject({ partial: true, total: 4, summary: { scored: 2 } });
    expect(partial.cases.map((c) => c.actualBadge)).toEqual(["verified", "verified"]);

    // The owner raises the cap; the resume runs only what is left.
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), capUsd: 10 }));
    Object.assign(ledger, { envCapUsd: 10 });
    paidFor.length = 0;
    const left = new Set(RunFolder.open(root, "r").remaining());
    await go(sample.filter((c) => left.has(c.id)));
    expect(paidFor).toEqual(["eval-c", "eval-d"]);
    expect(RunFolder.open(root, "r").remaining()).toEqual([]);
    expect(run.modelCalls().map((c) => c.caseId)).toEqual(["a", "b", "c", "d"]);
  });
});
