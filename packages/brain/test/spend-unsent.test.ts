import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, GEMINI_AUDITOR } from "../src/profiles";
import type { SystemLayer } from "../src/prompt";
import { AnthropicModel } from "../src/providers/anthropic";
import { GeminiModel } from "../src/providers/gemini";
import { SpendLedger, watchSettlements, type SettledSpend } from "../src/spend";

/**
 * Production, 2026-12-08: auditor calls failed in about 200 ms with no tokens, and each was charged (and logged)
 * at its worst case, about $0.83, against the spend cap. A request that never left Spector can't have been
 * billed: its failure releases the reservation and logs $0. One that left and failed without a clear refusal
 * keeps the worst case, as before.
 */

const ledger = () => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 1000, calls: [], reservations: [], history: [] }));
  return new SpendLedger({ file, capUsd: 1000 });
};

const schema = z.object({ answer: z.string() });
const system: SystemLayer[] = [{ name: "test", text: "You are a test.", cache: false }];
const auditorReq = { binding: GEMINI_AUDITOR, system, user: "q", schema, maxTokens: 1000 };
const opusReq = { binding: BRAIN_PROFILES.sylis.composer, system, user: "q", schema, maxTokens: 1000 };

async function settledOf(call: () => Promise<unknown>): Promise<SettledSpend[]> {
  const settled: SettledSpend[] = [];
  await watchSettlements((s) => settled.push(s), () => call().catch(() => undefined));
  return settled;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a failed call is charged only if its request left", () => {
  it("second family (Gemini): a failure before the request is sent is released and logged at $0", async () => {
    // The SDK refuses this key while building the request's headers, before any fetch.
    vi.stubEnv("GEMINI_API_KEY", "auth_tokens/not-a-key");
    vi.stubEnv("GEMINI_AUDITOR_MODEL", "gemini-test");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const l = ledger();
    const settled = await settledOf(() => new GeminiModel(undefined, l).generate(auditorReq));
    expect(fetch).not.toHaveBeenCalled();
    expect(settled).toEqual([expect.objectContaining({ usd: 0, inputTokens: 0, outputTokens: 0 })]);
    expect(await l.status()).toMatchObject({ spentUsd: 0, reservedUsd: 0 });
  });

  it("second family (Gemini): a request that was sent and failed with no answer keeps the worst case", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-not-a-key");
    vi.stubEnv("GEMINI_AUDITOR_MODEL", "gemini-test");
    const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetch);
    const l = ledger();
    const settled = await settledOf(() => new GeminiModel(undefined, l).generate(auditorReq));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(settled[0]!.usd).toBeGreaterThan(0);
    expect((await l.status()).spentUsd).toBeGreaterThan(0);
  });

  it("Claude: a failure before the request is sent is released and logged at $0", async () => {
    // No credentials: the SDK refuses while building the request, before any fetch.
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("ANTHROPIC_AUTH_TOKEN", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const l = ledger();
    const settled = await settledOf(() => new AnthropicModel(undefined, l).generate(opusReq));
    expect(fetch).not.toHaveBeenCalled();
    expect(settled).toEqual([expect.objectContaining({ usd: 0 })]);
    expect(await l.status()).toMatchObject({ spentUsd: 0, reservedUsd: 0 });
  });

  it("Claude: a request that was sent and failed with no answer keeps the worst case", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-not-a-key");
    const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetch);
    const l = ledger();
    const settled = await settledOf(() => new AnthropicModel(undefined, l).generate(opusReq));
    expect(fetch).toHaveBeenCalled();
    expect(settled[0]!.usd).toBeGreaterThan(0);
  });
});
