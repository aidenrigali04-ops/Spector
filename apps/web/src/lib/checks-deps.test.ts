import { afterEach, describe, expect, it, vi } from "vitest";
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

const { citeCheckDeps, fixtureDelayMs, runStopped } = await import("./checks-deps");

const ctx = { runId: "wrun_1", spectorModel: "auto", maxCitations: 10, treatmentWaitCapSeconds: 0, today: "2026-12-06" } as unknown as RunContext;
const FIXTURE = { SPECTOR_FIXTURE_MODE: "true", SPECTOR_VERIFY_URL: "http://127.0.0.1:8787" };
const LIVE = {
  SPECTOR_VERIFY_URL: "http://127.0.0.1:8787",
  ANTHROPIC_API_KEY: "k",
  GEMINI_API_KEY: "k",
  GEMINI_AUDITOR_MODEL: "m",
};

afterEach(() => vi.useRealTimers());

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
    expect(fixtureDelayMs({ SPECTOR_FIXTURE_MODE: "false", SPECTOR_FIXTURE_DELAY_MS: "3000" })).toBe(0);
  });

  it("makes the fixture deps wait that long, so Stop can be tried in a browser", async () => {
    await citeCheckDeps(ctx, { ...FIXTURE }); // loads the fixtures, so only the delay is left to wait for
    vi.useFakeTimers();
    let ready = false;
    const pending = citeCheckDeps(ctx, { ...FIXTURE, SPECTOR_FIXTURE_DELAY_MS: "2000" }).then(() => (ready = true));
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
const workflowDeps = (c: RunContext, env: Record<string, string>) => citeCheckDeps(c, env, { stopped: runStopped(c.runId) });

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
