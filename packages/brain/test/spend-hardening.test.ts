import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR, MODEL_PRICES, priceForModel } from "../src/profiles";
import type { SystemLayer } from "../src/prompt";
import { AnthropicModel, createAnthropicClient } from "../src/providers/anthropic";
import { GeminiModel } from "../src/providers/gemini";
import {
  estimateInputTokens,
  FALLBACK_HOPS,
  SpendCapReached,
  SpendLedger,
  spendFileFromEnv,
  worstCaseUsd,
  type SpendState,
} from "../src/spend";

/** Fix round 1 (review of ea69638): retries, one machine-wide ledger, a recorded cap, and the minor points. */

const dir = () => mkdtempSync(join(tmpdir(), "spend-"));
const seeded = (storedCapUsd: number) => {
  const file = join(dir(), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: storedCapUsd, calls: [], reservations: [], history: [] }));
  return file;
};
const read = (file: string) => JSON.parse(readFileSync(file, "utf8")) as SpendState;
const YES = { SPEND_RESET_CONFIRMED: "yes" };

const schema = z.object({ answer: z.string() });
const system: SystemLayer[] = [{ name: "test", text: "You are a test.", cache: true }];
const opusReq = { binding: BRAIN_PROFILES.sylis.composer, system, user: "q", schema, maxTokens: 1000 };
const failing = (err: unknown) => {
  const parse = vi.fn().mockRejectedValue(err);
  return { client: { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0], parse };
};

describe("1. retries never run inside one reservation", () => {
  it("builds the production Anthropic client with SDK retries off", () => {
    expect(createAnthropicClient({ apiKey: "test-not-a-key" }).maxRetries).toBe(0);
  });

  it("the default AnthropicModel uses that client", () => {
    const src = readFileSync(join(import.meta.dirname, "../src/providers/anthropic.ts"), "utf8");
    expect(src).toMatch(/const client = given \?\? createAnthropicClient\(\)/);
    expect(src.match(/new Anthropic\(/g)).toHaveLength(1);
    expect(src).toMatch(/new Anthropic\(\{ \.\.\.opts, maxRetries: 0, fetch: meteredFetch \}\)/);
  });

  it("the auditor client passes no retry options (its SDK then makes one attempt)", () => {
    const src = readFileSync(join(import.meta.dirname, "../src/providers/gemini.ts"), "utf8");
    expect(src).not.toMatch(/retryOptions\s*:/);
    expect(src.match(/new GoogleGenAI\(/g)).toHaveLength(1);
  });

  it.each([500, 502, 503, 529, 408, 409])("keeps the worst-case charge after a %i (the work may have been billed)", async (status) => {
    const l = new SpendLedger({ file: seeded(1000), capUsd: 5 });
    const { client } = failing(Object.assign(new Error("server error"), { status }));
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toMatchObject({ code: "provider" });
    const s = await l.status();
    expect(s.reservedUsd).toBe(0);
    expect(s.spentUsd).toBeGreaterThan(1000 * 20 / 1e6);
  });

  it("keeps the worst-case charge after a timeout or abort with no status", async () => {
    const l = new SpendLedger({ file: seeded(1000), capUsd: 5 });
    const { client } = failing(Object.assign(new Error("Request timed out."), { name: "APIConnectionTimeoutError" }));
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toBeDefined();
    expect((await l.status()).spentUsd).toBeGreaterThan(0);
  });

  it.each([400, 401, 402, 403, 404, 413, 429])("releases the reservation after a %i (refused before generating)", async (status) => {
    const l = new SpendLedger({ file: seeded(1000), capUsd: 5 });
    const { client } = failing(Object.assign(new Error("refused"), { status }));
    await expect(new AnthropicModel(client, l).generate(opusReq)).rejects.toMatchObject({ code: "provider" });
    expect(await l.status()).toMatchObject({ spentUsd: 0, reservedUsd: 0 });
  });

  it("a retry by the caller is a second call with its own reservation", async () => {
    const l = new SpendLedger({ file: seeded(1000), capUsd: 5 });
    const { client, parse } = failing(Object.assign(new Error("overloaded"), { status: 529 }));
    const model = new AnthropicModel(client, l);
    await model.generate(opusReq).catch(() => undefined);
    await model.generate(opusReq).catch(() => undefined);
    expect(parse).toHaveBeenCalledTimes(2);
    expect((await l.status()).calls).toBe(2);
  });
});

describe("2. one ledger for the whole machine", () => {
  it("defaults to ~/.spector/spend.json, outside every checkout; SPECTOR_SPEND_FILE overrides", () => {
    expect(spendFileFromEnv({})).toBe(join(homedir(), ".spector", "spend.json"));
    expect(spendFileFromEnv({ SPECTOR_SPEND_FILE: "/x/y.json" })).toBe("/x/y.json");
  });

  it("refuses every live call when the ledger does not exist, and never creates it", async () => {
    const file = join(dir(), "spend.json");
    const l = new SpendLedger({ file, capUsd: 30 });
    const parse = vi.fn();
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    const err = await new AnthropicModel(client, l).generate(opusReq).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SpendCapReached);
    expect((err as SpendCapReached).reason).toBe("ledger_unavailable");
    expect(parse).not.toHaveBeenCalled();
    expect(existsSync(file)).toBe(false);
  });

  it("status reads a missing ledger without creating it", async () => {
    const file = join(dir(), "spend.json");
    const s = await new SpendLedger({ file, capUsd: 30 }).status();
    expect(s).toMatchObject({ initialized: false, storedCapUsd: null, capUsd: null, remainingUsd: 0 });
    expect(existsSync(file)).toBe(false);
  });

  it("status never writes, even with stale reservations to show", async () => {
    let t = 0;
    const file = seeded(10);
    const l = new SpendLedger({ file, capUsd: 10, now: () => t, staleAfterMs: 1000 });
    await l.reserve("top", 1);
    const before = readFileSync(file, "utf8");
    t = 5000;
    expect((await l.status()).spentUsd).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("only the confirmed reset creates it, and it needs a cap to do so", async () => {
    const file = join(dir(), "nested", "spend.json");
    const l = new SpendLedger({ file, capUsd: 30 });
    await expect(l.reset({}, { capUsd: 30 })).rejects.toThrow(/SPEND_RESET_CONFIRMED=yes/);
    await expect(l.reset(YES)).rejects.toThrow(/cap/);
    expect(existsSync(file)).toBe(false);
    await l.reset(YES, { capUsd: 30 });
    expect(read(file)).toMatchObject({ version: 2, capUsd: 30, calls: [], reservations: [] });
    expect(read(file).history).toEqual([expect.objectContaining({ event: "created", capUsd: 30, spentUsd: 0 })]);
    await l.reserve("small", 1);
  });

  it("a ledger deleted after use refuses again (no silent reset to $0)", async () => {
    const file = seeded(30);
    const l = new SpendLedger({ file, capUsd: 30 });
    await l.reserve("small", 1);
    const { rmSync } = await import("node:fs");
    rmSync(file);
    await expect(l.reserve("small", 1)).rejects.toMatchObject({ reason: "ledger_unavailable" });
  });

  it("refuses a version 1 ledger (no stored cap)", async () => {
    const file = join(dir(), "spend.json");
    writeFileSync(file, JSON.stringify({ version: 1, calls: [], reservations: [] }));
    await expect(new SpendLedger({ file, capUsd: 30 }).reserve("small", 1)).rejects.toMatchObject({ reason: "ledger_unavailable" });
  });
});

describe("3. the cap is recorded in the ledger", () => {
  it("the effective cap is the lower of the stored cap and SPECTOR_SPEND_CAP_USD: the env can only lower it", async () => {
    const file = seeded(30);
    await expect(new SpendLedger({ file, capUsd: 100 }).reserve("top", 31)).rejects.toMatchObject({ reason: "cap_reached" });
    await expect(new SpendLedger({ file, capUsd: 5 }).reserve("top", 6)).rejects.toMatchObject({ reason: "cap_reached" });
    await new SpendLedger({ file, capUsd: 100 }).reserve("top", 29);
    expect(await new SpendLedger({ file, capUsd: 100 }).status()).toMatchObject({ storedCapUsd: 30, envCapUsd: 100, capUsd: 30, remainingUsd: 1 });
  });

  it("the env cap is still required", async () => {
    await expect(new SpendLedger({ file: seeded(30), capUsd: null }).reserve("small", 0.01)).rejects.toMatchObject({ reason: "no_cap" });
  });

  it("raising the stored cap needs SPEND_CAP_CONFIRMED=yes and leaves a dated history line", async () => {
    let t = Date.parse("2026-12-06T12:00:00Z");
    const file = seeded(30);
    const l = new SpendLedger({ file, capUsd: 100, now: () => t });
    await expect(l.setCap(50, {})).rejects.toThrow(/SPEND_CAP_CONFIRMED=yes/);
    expect(read(file).capUsd).toBe(30);
    await l.setCap(50, { SPEND_CAP_CONFIRMED: "yes" });
    t += 1000;
    await l.setCap(40, { SPEND_CAP_CONFIRMED: "yes" });
    expect(read(file).capUsd).toBe(40);
    expect(read(file).history).toEqual([
      { at: "2026-12-06T12:00:00.000Z", event: "cap_raised", capUsd: 50, spentUsd: 0 },
      { at: "2026-12-06T12:00:01.000Z", event: "cap_lowered", capUsd: 40, spentUsd: 0 },
    ]);
  });

  it("a reset keeps the history and records what was spent before it", async () => {
    const file = seeded(30);
    const l = new SpendLedger({ file, capUsd: 30 });
    const r = await l.reserve("small", 1);
    await l.settle(r, { key: "small", usd: 0.5, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
    await l.reset(YES);
    expect(read(file).history.at(-1)).toMatchObject({ event: "reset", capUsd: 30, spentUsd: 0.5 });
    expect(read(file).capUsd).toBe(30);
  });
});

describe("4. minor points", () => {
  it("takes over a lock left by a dead process (older than 30 s)", async () => {
    const file = seeded(10);
    mkdirSync(`${file}.lock`);
    writeFileSync(join(`${file}.lock`, "owner.json"), JSON.stringify({ token: "dead", pid: 1, atMs: Date.now() - 60_000 }));
    await new SpendLedger({ file, capUsd: 10 }).reserve("small", 1);
    expect(readdirSync(dirname(file))).toEqual(["spend.json"]);
  });

  it("never steals a fresh lock: it waits, then refuses", async () => {
    const file = seeded(10);
    mkdirSync(`${file}.lock`);
    writeFileSync(join(`${file}.lock`, "owner.json"), JSON.stringify({ token: "alive", pid: 1, atMs: Date.now() }));
    await expect(new SpendLedger({ file, capUsd: 10, lockTimeoutMs: 100 }).reserve("small", 1)).rejects.toMatchObject({
      reason: "ledger_unavailable",
    });
    expect(JSON.parse(readFileSync(join(`${file}.lock`, "owner.json"), "utf8")).token).toBe("alive");
    expect(read(file).reservations).toEqual([]);
  });

  it("many concurrent ledgers on one file lose no reservation", async () => {
    const file = seeded(1000);
    await Promise.all(Array.from({ length: 30 }, () => new SpendLedger({ file, capUsd: 1000 }).reserve("small", 1)));
    expect(read(file).reservations).toHaveLength(30);
  });

  it("reserves for the whole fallback chain", async () => {
    expect(FALLBACK_HOPS).toBeGreaterThanOrEqual(2);
    const file = seeded(1000);
    const l = new SpendLedger({ file, capUsd: 100 });
    let reserved = 0;
    const parse = vi.fn().mockImplementation(async () => {
      reserved = (await l.status()).reservedUsd;
      throw Object.assign(new Error("refused"), { status: 400 });
    });
    const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    await new AnthropicModel(client, l).generate(opusReq).catch(() => undefined);
    const e = { inputTokens: estimateInputTokens(opusReq), outputTokens: 1000, cacheWrite: true, fallbackAttempts: 0 };
    const oneAttempt = worstCaseUsd(MODEL_PRICES.opus, e);
    expect(reserved).toBeCloseTo((1 + FALLBACK_HOPS) * oneAttempt, 9);
  });

  it("estimates input at 2 characters a token, so dense legal text is not under-reserved", () => {
    const user = "See 347 U.S. 483, 495 (1954); 28 U.S.C. § 1331; Fed. R. Civ. P. 12(b)(6). ".repeat(400);
    const tokens = estimateInputTokens({ system: [], user, schema: z.object({}) });
    expect(tokens).toBeGreaterThanOrEqual(user.length / 2);
  });

  it("prices an auditor id that is not listed at the highest listed price, a listed one at the auditor price", () => {
    const model = GEMINI_AUDITOR.model;
    expect(priceForModel(model, "some-new-model")).toMatchObject({ ledgerKey: "auditor", inputPerMTok: 4, outputPerMTok: 20 });
    expect(priceForModel(model)).toMatchObject({ inputPerMTok: 4, outputPerMTok: 20 });
    expect(priceForModel(model, "priced-id", ["priced-id"])).toEqual(MODEL_PRICES.geminiAuditor);
    expect(priceForModel(FIXED_ROLES.tiebreaker.model)).toEqual(MODEL_PRICES.opus);
  });

  it("an unlisted auditor id never reaches the ledger file", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "secret-auditor-id-123";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"answer":"ok"}', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1 } });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];
    const file = seeded(1000);
    await new GeminiModel(client, new SpendLedger({ file, capUsd: 5 })).generate({ binding: GEMINI_AUDITOR, system, user: "q", schema });
    expect(readFileSync(file, "utf8")).not.toContain("secret-auditor-id-123");
    expect(read(file).calls[0]?.key).toBe("auditor");
  });
});
