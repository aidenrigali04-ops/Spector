import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR } from "../src/profiles";
import type { SystemLayer } from "../src/prompt";
import { AnthropicModel } from "../src/providers/anthropic";
import { GeminiModel } from "../src/providers/gemini";
import { SpendCapReached, SpendLedger, stealStaleLock, type SpendState } from "../src/spend";

/** Fix round 2 (review of 212b678). */

const seeded = (state: Partial<SpendState> & Record<string, unknown> = {}) => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [], ...state }));
  return file;
};
const schema = z.object({ answer: z.string() });
const system: SystemLayer[] = [{ name: "test", text: "You are a test.", cache: false }];

describe("1. one auditor call is exactly one billed request", () => {
  it("turns off the SDK's automatic continuation on every request", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"answer":"ok"}', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1 } });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];
    await new GeminiModel(client, new SpendLedger({ file: seeded(), capUsd: 5 })).generate({ binding: GEMINI_AUDITOR, system, user: "q", schema });
    expect(generateContent).toHaveBeenCalledTimes(1);
    expect(generateContent.mock.calls[0]?.[0].config.automaticContinuation).toBe(false);
  });

  it("the provider source passes it and passes no tools (the path where the option applies)", () => {
    const src = readFileSync(join(import.meta.dirname, "../src/providers/gemini.ts"), "utf8");
    expect(src).toMatch(/automaticContinuation: false/);
    expect(src).not.toMatch(/\btools\s*:/);
  });
});

describe("2. a damaged ledger refuses every call", () => {
  const damaged: Array<[string, Record<string, unknown>]> = [
    ["a string usd", { calls: [{ id: "a", key: "top", at: "x", usd: "0.5", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }] }],
    ["a negative usd", { calls: [{ id: "a", key: "top", at: "x", usd: -1, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }] }],
    ["a null token count", { calls: [{ id: "a", key: "top", at: "x", usd: 1, inputTokens: null, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }] }],
    ["a reservation without an amount", { reservations: [{ id: "r", key: "top", atMs: 1, pid: 1 }] }],
    ["a reservation with a string time", { reservations: [{ id: "r", key: "top", atMs: "1", usd: 1, pid: 1 }] }],
    ["a string cap", { capUsd: "100" }],
  ];

  it.each(damaged)("refuses with %s, and status says the file is damaged", async (_name, fields) => {
    const file = seeded(fields);
    const l = new SpendLedger({ file, capUsd: 30 });
    await expect(l.reserve("small", 0.01)).rejects.toMatchObject({ reason: "ledger_unavailable" });
    const s = await l.status();
    expect(s.damaged).toMatch(/damaged/);
    expect(s).toMatchObject({ capUsd: null, remainingUsd: 0 });
  });

  it("an intact ledger is not damaged", async () => {
    expect((await new SpendLedger({ file: seeded(), capUsd: 30 }).status()).damaged).toBeNull();
  });
});

describe("3. SPECTOR_SPEND_FILE must be absolute", () => {
  it("refuses a relative path with a plain message, without creating anything", async () => {
    const l = new SpendLedger({ file: "relative/spend.json", capUsd: 30 });
    const err = await l.reserve("small", 0.01).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect((err as Error).message).toMatch(/SPECTOR_SPEND_FILE must be an absolute path/);
    expect(existsSync("relative")).toBe(false);
    expect((await l.status()).damaged).toMatch(/absolute path/);
  });
});

describe("4. an unnamed fallback step is priced at the highest listed price", () => {
  it("charges a fallback_message with no model at the top price, even when the mid tier was requested", async () => {
    const l = new SpendLedger({ file: seeded(), capUsd: 5 });
    const parse = vi.fn().mockResolvedValue({
      stop_reason: "end_turn",
      parsed_output: { answer: "ok" },
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        iterations: [
          { type: "message", model: null, input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          { type: "fallback_message", model: null, input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        ],
      },
    });
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    await new AnthropicModel(client, l).generate({ binding: BRAIN_PROFILES.lyxe.composer, system, user: "q", schema, maxTokens: 100 });
    // Requested (mid) hop at $2, unnamed fallback hop at the highest listed price ($4), per million.
    expect((await l.status()).spentUsd).toBeCloseTo((1000 * 2 + 1000 * 4) / 1e6, 12);
  });
});

describe("5. the lock", () => {
  it("stealing a lock judged stale never removes a lock that has since been replaced", () => {
    const lock = join(mkdtempSync(join(tmpdir(), "lock-")), "spend.json.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ token: "fresh", pid: 1, atMs: Date.now() }));
    stealStaleLock(lock, "old-dead-token");
    expect(JSON.parse(readFileSync(join(lock, "owner.json"), "utf8")).token).toBe("fresh");
  });

  it("stealing removes the stale lock it judged", () => {
    const lock = join(mkdtempSync(join(tmpdir(), "lock-")), "spend.json.lock");
    mkdirSync(lock);
    writeFileSync(join(lock, "owner.json"), JSON.stringify({ token: "dead", pid: 1, atMs: 0 }));
    stealStaleLock(lock, "dead");
    expect(existsSync(lock)).toBe(false);
  });

  it("a holder that lost its lock (a 30 s stall) refuses its write and its call", async () => {
    const file = seeded();
    const before = readFileSync(file, "utf8");
    // `now` runs inside the locked section: simulate another process taking the lock over meanwhile.
    const now = () => {
      writeFileSync(join(`${file}.lock`, "owner.json"), JSON.stringify({ token: "thief", pid: 2, atMs: Date.now() }));
      return Date.now();
    };
    await expect(new SpendLedger({ file, capUsd: 30, now }).reserve("small", 0.01)).rejects.toMatchObject({ reason: "ledger_unavailable" });
    expect(readFileSync(file, "utf8")).toBe(before);
    // The thief's lock is left alone.
    expect(JSON.parse(readFileSync(join(`${file}.lock`, "owner.json"), "utf8")).token).toBe("thief");
  });
});
