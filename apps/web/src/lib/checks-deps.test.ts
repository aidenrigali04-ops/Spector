import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DiskCache, getCapVolume, LayeredCache, MemoryCache } from "@spector/sources";
import type { RunContext } from "@/workflows/orchestrate";

const statuses = new Map<string, string | Error>();
vi.mock("workflow/api", () => ({
  getRun: (id: string) => ({
    get status() {
      const s = statuses.get(id);
      return s instanceof Error ? Promise.reject(s) : Promise.resolve(s ?? "running");
    },
  }),
}));

const {
  citeCheckDeps,
  createLiveSourceCache,
  fixtureDelayMs,
  runStopped,
  treatmentHourlyRequests,
  treatmentMinuteRequests,
} = await import("./checks-deps");

const ctx = {
  runId: "wrun_1",
  spectorModel: "auto",
  maxCitations: 10,
  treatmentWaitCapSeconds: 0,
  today: "2026-12-06",
} as unknown as RunContext;
const FIXTURE = { SPECTOR_FIXTURE_MODE: "true", SPECTOR_VERIFY_URL: "http://127.0.0.1:8787" };
const LIVE = {
  SPECTOR_VERIFY_URL: "http://127.0.0.1:8787",
  ANTHROPIC_API_KEY: "k",
  GEMINI_API_KEY: "k",
  GEMINI_AUDITOR_MODEL: "m",
};

afterEach(() => vi.useRealTimers());

describe("the treatment check's CourtListener shares", () => {
  it("default to 2 a minute and 20 an hour, read their settings, and ignore odd values", () => {
    expect(treatmentMinuteRequests({})).toBe(2);
    expect(treatmentHourlyRequests({})).toBe(20);
    expect(treatmentMinuteRequests({ SPECTOR_TREATMENT_MINUTE_REQUESTS: "1" })).toBe(1);
    expect(treatmentHourlyRequests({ SPECTOR_TREATMENT_HOURLY_REQUESTS: "40" })).toBe(40);
    expect(treatmentMinuteRequests({ SPECTOR_TREATMENT_MINUTE_REQUESTS: "fast" })).toBe(2);
    // Another checks setting that would fail to parse never reaches them.
    expect(treatmentMinuteRequests({ SPECTOR_CHECKS_ENABLED: {} as never })).toBe(2);
  });
});

describe("SPECTOR_FIXTURE_DELAY_MS", () => {
  it("is read in fixture mode only, 0 to 5000, default 0", () => {
    expect(fixtureDelayMs({ ...FIXTURE })).toBe(0);
    expect(fixtureDelayMs({ ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "1500" })).toBe(1500);
    expect(fixtureDelayMs({ ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "5000" })).toBe(5000);
    expect(fixtureDelayMs({ ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "5001" })).toBe(0);
    expect(fixtureDelayMs({ ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "-1" })).toBe(0);
    expect(fixtureDelayMs({ ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "soon" })).toBe(0);
  });

  it("is ignored outside fixture mode", () => {
    expect(fixtureDelayMs({ ...LIVE, SPECTOR_FIXTURE_DELAY_MS: "3000" })).toBe(0);
    expect(
      fixtureDelayMs({ SPECTOR_FIXTURE_MODE: "false", SPECTOR_FIXTURE_DELAY_MS: "3000" }),
    ).toBe(0);
  });

  it("makes the fixture deps wait that long, so Stop can be tried in a browser", async () => {
    await citeCheckDeps(ctx, { ...FIXTURE }); // loads the fixtures, so only the delay is left to wait for
    vi.useFakeTimers();
    let ready = false;
    const pending = citeCheckDeps(ctx, { ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "2000" }).then(
      () => (ready = true),
    );
    await vi.advanceTimersByTimeAsync(1999);
    expect(ready).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(ready).toBe(true);
  });

  it("does not make live deps wait", async () => {
    vi.useFakeTimers();
    const deps = await citeCheckDeps(ctx, { ...LIVE, SPECTOR_FIXTURE_DELAY_MS: "5000" });
    expect(deps.today).toBe("2026-12-06");
  });
});

/** The workflow's deps: `stopped` reads the run's status (steps.ts). */
const workflowDeps = (c: RunContext, env: Record<string, string>) =>
  citeCheckDeps(c, env, { stopped: runStopped(c.runId) });

describe("a stopped check starts no new work", () => {
  it("deps.stopped is true once the run is cancelled, in fixture mode and live", async () => {
    for (const env of [FIXTURE, LIVE]) {
      const deps = await workflowDeps(ctx, { ...env });
      statuses.set("wrun_1", "running");
      expect(await deps.stopped!()).toBe(false);
      statuses.set("wrun_1", "cancelled");
      expect(await deps.stopped!()).toBe(true);
    }
  });

  it("without the option (a chat turn) there is no stopped, so no run status is ever read", async () => {
    const deps = await citeCheckDeps({ ...ctx, runId: "chat-1" } as RunContext, { ...FIXTURE });
    expect(deps.stopped).toBeUndefined();
  });

  it("is false for a finished run", async () => {
    const deps = await workflowDeps(ctx, { ...FIXTURE });
    statuses.set("wrun_1", "completed");
    expect(await deps.stopped!()).toBe(false);
  });

  it("a failed status read is not a stop at first, is logged once with the run id only, and three in a row fail closed", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const deps = await workflowDeps({ ...ctx, runId: "wrun_flaky" } as RunContext, { ...FIXTURE });
    statuses.set("wrun_flaky", new Error("secret provider text anthropic"));
    expect(await deps.stopped!()).toBe(false);
    expect(await deps.stopped!()).toBe(false);
    expect(await deps.stopped!()).toBe(true);
    expect(await deps.stopped!()).toBe(true);
    expect(log).toHaveBeenCalledTimes(1);
    const text = JSON.stringify(log.mock.calls);
    expect(text).toContain("wrun_flaky");
    expect(text).not.toMatch(/secret|anthropic|claude|gemini/i);
    log.mockRestore();
  });

  it("one good read resets the count, so a flaky read that recovers never stops a check", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const deps = await workflowDeps({ ...ctx, runId: "wrun_blip" } as RunContext, { ...FIXTURE });
    for (let round = 0; round < 3; round++) {
      statuses.set("wrun_blip", new Error("down"));
      expect(await deps.stopped!()).toBe(false);
      expect(await deps.stopped!()).toBe(false);
      statuses.set("wrun_blip", "running");
      expect(await deps.stopped!()).toBe(false);
    }
    log.mockRestore();
  });
});

describe("the source cache", () => {
  const dataDir = mkdtempSync(join(tmpdir(), "spector-checks-deps-"));
  const cacheDir = join(dataDir, "source-cache");
  afterEach(() => vi.restoreAllMocks());
  afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

  it("live: one process-wide cache, memory in front of disk under <data dir>/source-cache, reused by every step", async () => {
    const env = { ...LIVE, SPECTOR_DATA_DIR: dataDir };
    const a = await citeCheckDeps(ctx, env);
    const b = await citeCheckDeps(ctx, env);
    expect(a.sources.cache).toBe(b.sources.cache);
    expect(a.sources.cache).toBeInstanceOf(LayeredCache);
    await a.sources.cache.set("cl:test", "kept", 60);
    expect(readdirSync(cacheDir).length).toBeGreaterThan(0);
    expect(await new DiskCache(cacheDir).get("cl:test")).toBe("kept");
  });

  it("live mode remembers CourtListener rate limits; fixture mode does not", async () => {
    expect(
      (await citeCheckDeps(ctx, { ...LIVE, SPECTOR_DATA_DIR: dataDir })).sources.rememberRateLimits,
    ).toBe(true);
    expect(
      (await citeCheckDeps(ctx, { ...FIXTURE, SPECTOR_DATA_DIR: dataDir })).sources
        .rememberRateLimits,
    ).toBeUndefined();
  });

  it("a real fixture-mode look-up stays in the step's own cache: the disk cache stays empty and the live cache never sees it", async () => {
    rmSync(cacheDir, { recursive: true, force: true });
    const set = vi.spyOn(DiskCache.prototype, "set");
    const fixture = await citeCheckDeps(ctx, { ...FIXTURE, SPECTOR_DATA_DIR: dataDir });
    const res = await getCapVolume("U.S.", "309", fixture.sources);
    expect(res.ok && res.value.length).toBeGreaterThan(0);
    expect(await fixture.sources.cache.get("cap:vol:us:309")).toBeDefined();
    expect(set).not.toHaveBeenCalled();
    expect(existsSync(cacheDir) ? readdirSync(cacheDir) : []).toEqual([]);
    const live = await citeCheckDeps(ctx, { ...LIVE, SPECTOR_DATA_DIR: dataDir });
    expect(await live.sources.cache.get("cap:vol:us:309")).toBeUndefined();
  });

  it("on Vercel or in production there is no durable disk: a bounded memory cache only", async () => {
    for (const env of [
      { VERCEL: "1", SPECTOR_DATA_DIR: dataDir },
      { NODE_ENV: "production", SPECTOR_DATA_DIR: dataDir },
    ]) {
      const cache = createLiveSourceCache(env);
      expect(cache).toBeInstanceOf(MemoryCache);
      for (let i = 0; i < 2001; i++) await cache.set(`k${i}`, i);
      expect(await cache.get("k0")).toBeUndefined();
      expect(await cache.get("k2000")).toBe(2000);
      await cache.set("huge", "x".repeat(65 * 1024 * 1024)); // over the ~64 MB budget: skipped
      expect(await cache.get("huge")).toBeUndefined();
      expect(await cache.get("k2000")).toBe(2000);
    }
  });

  it("fixture mode keeps a fresh memory cache per step and never touches the live or disk cache", async () => {
    rmSync(cacheDir, { recursive: true, force: true });
    const touched = (["get", "getEntry", "set", "prune"] as const).map((m) =>
      vi.spyOn(DiskCache.prototype, m),
    );
    const env = { ...FIXTURE, SPECTOR_DATA_DIR: dataDir };
    const a = await citeCheckDeps(ctx, env);
    const b = await citeCheckDeps(ctx, env);
    expect(a.sources.cache).toBeInstanceOf(MemoryCache);
    expect(a.sources.cache).not.toBe(b.sources.cache);
    await a.sources.cache.set("cl:recorded", "fixture answer", 60);
    expect(await b.sources.cache.get("cl:recorded")).toBeUndefined();
    const live = await citeCheckDeps(ctx, { ...LIVE, SPECTOR_DATA_DIR: dataDir });
    expect(live.sources.cache).not.toBe(a.sources.cache);
    expect(await live.sources.cache.get("cl:recorded")).toBeUndefined();
    touched.forEach((spy) => spy.mockClear());
    await a.sources.cache.set("cl:recorded-2", "fixture answer", 60);
    await a.sources.cache.get("cl:recorded-2");
    for (const spy of touched) expect(spy).not.toHaveBeenCalled();
    expect(existsSync(cacheDir)).toBe(false);
  });
});
