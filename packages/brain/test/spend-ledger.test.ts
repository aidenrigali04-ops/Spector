import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR, MODEL_PRICES } from "../src/profiles";
import { AnthropicModel } from "../src/providers/anthropic";
import { GeminiModel } from "../src/providers/gemini";
import { BrainError, publicErrorMessage } from "../src/providers/types";
import type { SystemLayer } from "../src/prompt";
import {
  parseSpendCap,
  SpendCapReached,
  SpendLedger,
  spendLedgerFromEnv,
  UnpricedModelError,
  usageCost,
  type SpendState,
} from "../src/spend";

/** A ledger file already created by the confirmed command, with a high stored cap so the env cap governs. */
const tmpFile = (storedCapUsd = 1000) => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: storedCapUsd, calls: [], reservations: [], history: [] }));
  return file;
};
const ledger = (capUsd: number | null, file = tmpFile(), extra: Partial<ConstructorParameters<typeof SpendLedger>[0]> = {}) =>
  new SpendLedger({ file, capUsd, ...extra });

const schema = z.object({ answer: z.string() });
const system: SystemLayer[] = [{ name: "test", text: "You are a test.", cache: true }];
const opusReq = { binding: BRAIN_PROFILES.sylis.composer, system, user: "q", schema, maxTokens: 1000 };
const okResponse = {
  stop_reason: "end_turn",
  parsed_output: { answer: "ok" },
  usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 400, iterations: [] },
};
function fakeAnthropic(response: unknown = okResponse) {
  const parse = vi.fn().mockResolvedValue(response);
  const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
  return { client, parse };
}

describe("parseSpendCap", () => {
  it("is null when unset, empty, zero, negative or unparseable", () => {
    for (const v of [undefined, "", "  ", "0", "-5", "abc", "$30", "30usd", "NaN", "Infinity"]) expect(parseSpendCap(v)).toBeNull();
    expect(parseSpendCap("30")).toBe(30);
    expect(parseSpendCap(" 12.5 ")).toBe(12.5);
  });
});

describe("usageCost", () => {
  it("prices input, output, cache reads at 10% and cache writes at 125% of input", () => {
    const p = MODEL_PRICES.opus;
    const usd = usageCost(p, { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 });
    expect(usd).toBeCloseTo(4 + 20 + 0.4 + 5, 9);
  });
});

describe("SpendLedger: the hard stop", () => {
  it("refuses every live call when the cap is unset, before the request is sent", async () => {
    for (const cap of [undefined, "", "0", "nope"]) {
      const l = spendLedgerFromEnv({ SPECTOR_SPEND_CAP_USD: cap, SPECTOR_SPEND_FILE: tmpFile() });
      const { client, parse } = fakeAnthropic();
      await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toBeInstanceOf(SpendCapReached);
      expect(parse).not.toHaveBeenCalled();
    }
  });

  it("refuses before the request when the worst case would pass the cap", async () => {
    // Worst case of one call at max_tokens 1000 on the top tier is over $0.02 of output alone.
    const l = ledger(0.01);
    const { client, parse } = fakeAnthropic();
    const err = await new AnthropicModel(client, l).generate(opusReq).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect(err).toBeInstanceOf(BrainError);
    expect(parse).not.toHaveBeenCalled();
    expect((await l.status()).reservedUsd).toBe(0);
  });

  it("refuses the reservation that would cross the cap and keeps the earlier ones", async () => {
    const l = ledger(1);
    await l.reserve("top", 0.6);
    await expect(l.reserve("top", 0.5)).rejects.toBeInstanceOf(SpendCapReached);
    const s = await l.status();
    expect(s.reservedUsd).toBeCloseTo(0.6, 9);
    expect(s.remainingUsd).toBeCloseTo(0.4, 9);
  });

  it("replaces the reservation with the actual usage after the call", async () => {
    const l = ledger(5);
    const { client } = fakeAnthropic();
    const r = await new AnthropicModel(client, l).generate(opusReq);
    expect(r.data).toEqual({ answer: "ok" });
    const s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.calls).toBe(1);
    // 1000 in × $4 + 500 out × $20 + 2000 cache read × $0.40 + 400 cache write × $5, per million.
    expect(s.spentUsd).toBeCloseTo((1000 * 4 + 500 * 20 + 2000 * 0.4 + 400 * 5) / 1e6, 12);
    const state = JSON.parse(readFileSync(l.file, "utf8")) as SpendState;
    expect(state.calls[0]).toMatchObject({ key: "top", inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 400 });
  });

  it("prices a server-side fallback attempt by the model that served it, an unknown one at the highest price", async () => {
    const l = ledger(5);
    const { client } = fakeAnthropic({
      ...okResponse,
      usage: {
        ...okResponse.usage,
        iterations: [
          { type: "message", model: null, input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          { type: "fallback_message", model: "unknown-model-9", input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        ],
      },
    });
    await new AnthropicModel(client, l).generate(opusReq);
    // Both attempts at the top-tier price (the highest listed).
    expect((await l.status()).spentUsd).toBeCloseTo(2 * (100 * 4 + 10 * 20) / 1e6, 12);
  });

  it("charges the actual usage of a response that is then refused or truncated", async () => {
    const l = ledger(5);
    const { client } = fakeAnthropic({ ...okResponse, stop_reason: "max_tokens" });
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toMatchObject({ code: "truncated" });
    const s = await l.status();
    expect(s.calls).toBe(1);
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeGreaterThan(0);
  });

  it("releases the reservation when the provider refuses before generating (429: not billed)", async () => {
    const l = ledger(5);
    const parse = vi.fn().mockRejectedValue(Object.assign(new Error("rate limited"), { status: 429 }));
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toMatchObject({ code: "provider" });
    expect(await l.status()).toMatchObject({ spentUsd: 0, reservedUsd: 0, calls: 0 });
  });

  it("charges the worst case when a call fails with no answer (it may have been billed)", async () => {
    const l = ledger(5);
    const parse = vi.fn().mockRejectedValue(new Error("socket hang up"));
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toBeInstanceOf(BrainError);
    const s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeGreaterThan(1000 * 20 / 1e6);
  });

  it("lets concurrent calls never overshoot the cap together", async () => {
    const l = ledger(1);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => l.reserve("top", 0.3)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason instanceof SpendCapReached)).toBe(true);
    expect((await l.status()).reservedUsd).toBeCloseTo(0.9, 9);
  });

  it("lets concurrent provider calls never overshoot, even when each finishes later", async () => {
    const l = ledger(0.2);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const parse = vi.fn().mockImplementation(async () => {
      await gate;
      return okResponse;
    });
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    const model = new AnthropicModel(client, l);
    const calls = Array.from({ length: 10 }, () => model.generate(opusReq).catch((e: unknown) => e));
    await new Promise((r) => setTimeout(r, 50));
    release();
    const out = await Promise.all(calls);
    const sent = parse.mock.calls.length;
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(10);
    expect(out.filter((o) => o instanceof SpendCapReached)).toHaveLength(10 - sent);
    expect((await l.status()).spentUsd).toBeLessThanOrEqual(0.2);
  });
});

describe("SpendLedger: persistence", () => {
  it("shares one total between two ledgers on the same file", async () => {
    const file = tmpFile();
    const a = ledger(1, file);
    const b = ledger(1, file);
    const r = await a.reserve("small", 0.4);
    await a.settle(r, { key: "small", usd: 0.25, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 });
    await b.reserve("top", 0.5);
    expect(await b.status()).toMatchObject({ calls: 1 });
    expect((await b.status()).spentUsd).toBeCloseTo(0.25, 9);
    expect((await a.status()).reservedUsd).toBeCloseTo(0.5, 9);
    await expect(a.reserve("top", 0.3)).rejects.toBeInstanceOf(SpendCapReached);
  });

  it("never resets on its own: a new ledger on the same file starts from the stored total", async () => {
    const file = tmpFile();
    const r = await ledger(10, file).reserve("top", 1);
    await ledger(10, file).settle(r, { key: "top", usd: 0.75, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
    expect((await ledger(10, file).status()).spentUsd).toBeCloseTo(0.75, 9);
  });

  it("writes the file atomically and leaves no lock or temp files behind", async () => {
    const file = tmpFile();
    const l = ledger(1, file);
    await Promise.all(Array.from({ length: 5 }, () => l.reserve("small", 0.01)));
    const { readdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    expect(readdirSync(dirname(file))).toEqual(["spend.json"]);
  });

  it("refuses when the file is corrupt (fails closed)", async () => {
    const file = tmpFile();
    writeFileSync(file, "{not json");
    await expect(ledger(5, file).reserve("top", 0.1)).rejects.toBeInstanceOf(SpendCapReached);
  });

  it("reset needs SPEND_RESET_CONFIRMED=yes", async () => {
    const l = ledger(1);
    await l.reserve("top", 0.5);
    await expect(l.reset({})).rejects.toThrow(/SPEND_RESET_CONFIRMED/);
    await l.reset({ SPEND_RESET_CONFIRMED: "yes" });
    expect(await l.status()).toMatchObject({ spentUsd: 0, reservedUsd: 0, calls: 0 });
  });
});

describe("SpendLedger: stale reservations", () => {
  it("keeps a crashed call's reservation counted, then charges it at its worst case once stale", async () => {
    const file = tmpFile();
    let t = 1_000_000;
    const crashed = ledger(1, file, { now: () => t, staleAfterMs: 60_000 });
    await crashed.reserve("top", 0.6); // the process dies here: never settled

    const later = ledger(1, file, { now: () => t, staleAfterMs: 60_000 });
    expect((await later.status()).reservedUsd).toBeCloseTo(0.6, 9);
    await expect(later.reserve("top", 0.5)).rejects.toBeInstanceOf(SpendCapReached);

    t += 61_000;
    const s = await later.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeCloseTo(0.6, 9);
    await later.reserve("small", 0.01); // the next write records the stale charge
    const state = JSON.parse(readFileSync(file, "utf8")) as SpendState;
    expect(state.calls[0]).toMatchObject({ stale: true, usd: 0.6 });
  });

  it("a call that settles after its reservation went stale replaces the stale charge", async () => {
    let t = 0;
    const l = ledger(5, tmpFile(), { now: () => t, staleAfterMs: 1000 });
    const r = await l.reserve("top", 2);
    t += 5000;
    await l.status();
    await l.settle(r, { key: "top", usd: 0.1, inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 });
    const s = await l.status();
    expect(s.spentUsd).toBeCloseTo(0.1, 9);
    expect(s.calls).toBe(1);
  });
});

describe("unpriced models", () => {
  it("refuses a call whose model has no price, never counting it as $0", async () => {
    const l = ledger(100);
    const { client, parse } = fakeAnthropic();
    const binding = { provider: "anthropic" as const, model: "some-unlisted-model", effort: "low" as const };
    await expect(new AnthropicModel(client, l).generate({ ...opusReq, binding })).rejects.toBeInstanceOf(UnpricedModelError);
    expect(parse).not.toHaveBeenCalled();
  });
});

describe("the auditor provider goes through the ledger too", () => {
  it("refuses without a cap and meters actual usage (thinking billed as output) with one", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({
      text: '{"answer":"ok"}',
      usageMetadata: { promptTokenCount: 3000, cachedContentTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 800 },
    });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];
    const req = { binding: GEMINI_AUDITOR, system, user: "q", schema, maxTokens: 1000 };

    await expect(new GeminiModel(client, ledger(null)).generate(req)).rejects.toBeInstanceOf(SpendCapReached);
    expect(generateContent).not.toHaveBeenCalled();

    const l = ledger(5);
    await new GeminiModel(client, l).generate(req);
    const s = await l.status();
    // The resolved id is not in AUDITOR_PRICED_IDS, so it is charged at the highest listed price.
    expect(s.spentUsd).toBeCloseTo((2000 * 4 + 1000 * 0.4 + 1000 * 20) / 1e6, 12);
    const state = JSON.parse(readFileSync(l.file, "utf8")) as SpendState;
    expect(state.calls[0]?.key).toBe("auditor");
  });
});

describe("the stop's public message", () => {
  it("is plain and names no provider or model", () => {
    const msg = publicErrorMessage(new SpendCapReached("cap_reached", "x"));
    expect(msg).toMatch(/spending limit/i);
    expect(msg).not.toMatch(/claude|anthropic|gemini|google|opus|sonnet|haiku|gpt|openai|model/i);
  });
});
