import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunContext } from "@/workflows/orchestrate";

const { citeCheckDeps, fixtureDelayMs } = await import("./checks-deps");

const ctx = { spectorModel: "auto", maxCitations: 10, treatmentWaitCapSeconds: 0, today: "2026-12-06" } as unknown as RunContext;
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
