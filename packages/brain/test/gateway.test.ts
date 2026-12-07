import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import testCallSample from "../recordings/test_call@1.json";
import {
  bundledRecordings,
  fileRecordings,
  layeredRecordings,
  memoryRecordings,
  recordingKey,
  RecordingSchema,
  type Recording,
} from "../src/gateway/recordings";
import { attemptMicros, costOfRun } from "../src/gateway/pricing";
import { hasAntSignIn, resolveAiMode } from "../src/gateway/mode";
import { runAiFeature, type GatewayDeps, type WorkLogEntry } from "../src/gateway/gateway";
import { testCall } from "../src/gateway/features";
import { MODEL_PRICES, PROVIDER_MODELS } from "../src/profiles";
import { BrainError, NO_TOKENS, type Attempt, type RunUsage, type StructuredModel } from "../src/providers/types";

const attempt = (over: Partial<Attempt> = {}): Attempt => ({
  model: PROVIDER_MODELS.opus,
  ...NO_TOKENS,
  billed: true,
  ...over,
});

const usageOf = (...attempts: Attempt[]): RunUsage => ({
  inputTokens: attempts.reduce((s, a) => s + a.inputTokens, 0),
  outputTokens: attempts.reduce((s, a) => s + a.outputTokens, 0),
  cacheReadTokens: attempts.reduce((s, a) => s + a.cacheReadTokens, 0),
  cacheWrite5mTokens: attempts.reduce((s, a) => s + a.cacheWrite5mTokens, 0),
  cacheWrite1hTokens: attempts.reduce((s, a) => s + a.cacheWrite1hTokens, 0),
  thinkingTokens: 0,
  attempts,
});

describe("pricing", () => {
  it("prices input, output and cache reads per million tokens", () => {
    // Opus 5.5: $4 in, $20 out, $0.20 cache read.
    const a = attempt({ inputTokens: 1_000, outputTokens: 500, cacheReadTokens: 10_000 });
    expect(attemptMicros(a)).toBe(4_000 + 10_000 + 2_000);
    expect(costOfRun(usageOf(a))).toEqual({ usd: 0.016, attempts: [0.016], complete: true });
  });

  it("charges 1.25× input for 5-minute cache writes and 2× for 1-hour writes", () => {
    expect(attemptMicros(attempt({ cacheWrite5mTokens: 1_000 }))).toBe(5_000);
    expect(attemptMicros(attempt({ cacheWrite1hTokens: 1_000 }))).toBe(8_000);
  });

  it("moves the whole attempt to the long-prompt tier once its prompt passes the threshold", () => {
    const haiku = MODEL_PRICES[PROVIDER_MODELS.haiku]!;
    const above = haiku.longPrompt!.above;
    const short = attempt({ model: PROVIDER_MODELS.haiku, inputTokens: above, outputTokens: 1_000 });
    // Cache reads and writes count toward the threshold too.
    const long = attempt({ model: PROVIDER_MODELS.haiku, inputTokens: above, cacheReadTokens: 1, outputTokens: 1_000 });
    expect(attemptMicros(short)).toBe(Math.round(above * haiku.input + 1_000 * haiku.output));
    expect(attemptMicros(long)).toBe(
      Math.round(above * haiku.longPrompt!.input + 1 * haiku.longPrompt!.cacheRead + 1_000 * haiku.longPrompt!.output),
    );
  });

  it("charges nothing for an attempt the provider doesn't bill", () => {
    expect(attemptMicros(attempt({ inputTokens: 5_000, billed: false }))).toBe(0);
  });

  it("leaves unknown costs out of the total and says the total is a floor", () => {
    const unknownBilling = attempt({ inputTokens: 5_000, billed: null });
    const unpriced = attempt({ model: "claude-unknown-9", inputTokens: 5_000 });
    const answered = attempt({ model: "claude-opus-5", inputTokens: 1_000, outputTokens: 100 });
    const cost = costOfRun(usageOf(unknownBilling, unpriced, answered));
    expect(cost).toEqual({ usd: 0.0075, attempts: [null, null, 0.0075], complete: false });
  });

  it("rounds each attempt to the micro-dollar so the parts add up to the total", () => {
    // Haiku 5.5 input is $0.10 per million: 3 tokens is 0.3 micro-dollars.
    const tiny = attempt({ model: PROVIDER_MODELS.haiku, inputTokens: 3 });
    const cost = costOfRun(usageOf(tiny, tiny, tiny, tiny, tiny));
    expect(cost.attempts).toEqual([0, 0, 0, 0, 0]);
    expect(cost.usd).toBe(0);
    const some = costOfRun(usageOf(attempt({ inputTokens: 1 }), attempt({ outputTokens: 1 })));
    expect(some.usd).toBe(0.000024);
  });

  it("has a price for every Claude model a run can be served by", () => {
    for (const [name, id] of Object.entries(PROVIDER_MODELS)) {
      if (id.startsWith("env:")) continue;
      expect(MODEL_PRICES[id], name).toBeDefined();
    }
    for (const id of ["claude-opus-5", "claude-opus-4-8", "claude-sonnet-5"]) expect(MODEL_PRICES[id], id).toBeDefined();
  });
});

describe("recordings", () => {
  it("keys a run by feature and version, adding an input hash that ignores key order", () => {
    expect(recordingKey(testCall, {})).toBe("test_call@1");
    expect(recordingKey({ name: "draft_memo", version: 3 }, undefined)).toBe("draft_memo@3");
    const a = recordingKey({ name: "draft_memo", version: 3 }, { topic: "leases", depth: 2 });
    const b = recordingKey({ name: "draft_memo", version: 3 }, { depth: 2, topic: "leases" });
    const c = recordingKey({ name: "draft_memo", version: 3 }, { depth: 3, topic: "leases" });
    expect(a).toMatch(/^draft_memo@3-[0-9a-f]{12}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("ships a valid sample for the test call that carries no usage", async () => {
    const sample = await bundledRecordings.get("test_call@1");
    expect(sample?.origin).toBe("sample");
    expect(sample?.requestedModel).toBe(testCall.binding.model);
    expect(sample?.effort).toBe(testCall.binding.effort);
    expect(testCall.output.safeParse(sample?.output).success).toBe(true);
    expect(costOfRun(sample!.usage).usd).toBe(0);
  });

  it("refuses a sample that claims usage, since no model produced it", () => {
    const bad = { ...testCallSample, usage: { ...testCallSample.usage, outputTokens: 12 } };
    expect(RecordingSchema.safeParse(bad).success).toBe(false);
    expect(() => memoryRecordings([bad])).toThrow(BrainError);
  });

  it("refuses two recordings with one key", () => {
    expect(() => memoryRecordings([testCallSample, testCallSample])).toThrow(/share the key/);
  });

  describe("on disk", () => {
    let dir: string | undefined;
    afterEach(async () => {
      if (dir) await rm(dir, { recursive: true, force: true });
    });

    it("saves and reads back a recording, and is consulted before the bundle", async () => {
      dir = await mkdtemp(join(tmpdir(), "specter-recordings-"));
      const store = fileRecordings(dir);
      expect(await store.get("test_call@1")).toBeUndefined();

      const live = liveRecording();
      await store.put(live);
      expect(JSON.parse(await readFile(join(dir, "test_call@1.json"), "utf8")).origin).toBe("live");
      expect(await store.get("test_call@1")).toEqual(live);
      expect((await layeredRecordings(store, bundledRecordings).get("test_call@1"))?.origin).toBe("live");
    });

    it("never builds a path from something that isn't a key", async () => {
      dir = await mkdtemp(join(tmpdir(), "specter-recordings-"));
      await expect(fileRecordings(dir).get("../secrets")).rejects.toThrow(/Not a recording key/);
    });
  });
});

describe("AI mode", () => {
  const never = () => false;

  it("always goes live in production, and refuses to replay there", () => {
    expect(resolveAiMode({ SPECTER_ENV: "production" }, never)).toEqual({
      mode: "live",
      why: "Production always calls Claude",
    });
    expect(() => resolveAiMode({ SPECTER_ENV: "production", SPECTER_AI_MODE: "replay" }, never)).toThrow(BrainError);
  });

  it("does what SPECTER_AI_MODE says outside production", () => {
    expect(resolveAiMode({ SPECTER_AI_MODE: "replay", ANTHROPIC_API_KEY: "x" }, never).mode).toBe("replay");
    expect(resolveAiMode({ SPECTER_AI_MODE: " Live " }, never).mode).toBe("live");
    expect(() => resolveAiMode({ SPECTER_AI_MODE: "record" }, never)).toThrow(/live or replay/);
  });

  it("goes live when it finds credentials, and replays when it finds none", () => {
    expect(resolveAiMode({ ANTHROPIC_API_KEY: "x" }, never)).toEqual({ mode: "live", why: "ANTHROPIC_API_KEY is set" });
    expect(resolveAiMode({ ANTHROPIC_AUTH_TOKEN: "x" }, never).mode).toBe("live");
    expect(resolveAiMode({}, () => true)).toEqual({ mode: "live", why: "Signed in with ant auth login" });
    expect(resolveAiMode({}, never)).toEqual({ mode: "replay", why: "No Claude credentials found" });
  });

  it("finds an ant sign-in by its credentials file alone", async () => {
    const dir = await mkdtemp(join(tmpdir(), "specter-ant-"));
    try {
      expect(hasAntSignIn({ ANTHROPIC_CONFIG_DIR: dir })).toBe(false);
      const { mkdir, writeFile } = await import("node:fs/promises");
      await mkdir(join(dir, "credentials"));
      await writeFile(join(dir, "credentials", "work.json"), "{}");
      expect(hasAntSignIn({ ANTHROPIC_CONFIG_DIR: dir })).toBe(true);
      expect(hasAntSignIn({ ANTHROPIC_CONFIG_DIR: dir, ANTHROPIC_PROFILE: "work" })).toBe(true);
      expect(hasAntSignIn({ ANTHROPIC_CONFIG_DIR: dir, ANTHROPIC_PROFILE: "default" })).toBe(false);
      expect(hasAntSignIn({ ANTHROPIC_CONFIG_DIR: dir, ANTHROPIC_PROFILE: "../credentials/work" })).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

const ctx = { workspaceId: "ws-1", userId: "user-1", userLabel: "Dana Whitfield" };

function liveRecording(): Recording {
  return {
    key: "test_call@1",
    origin: "live",
    recordedAt: "2026-12-06T12:00:00.000Z",
    requestedModel: PROVIDER_MODELS.opus,
    servedModel: PROVIDER_MODELS.opus,
    effort: "low",
    fellBack: false,
    latencyMs: 2_100,
    usage: usageOf(attempt({ inputTokens: 120, outputTokens: 40 })),
    output: { reply: "Received, and working." },
  };
}

function setup(model: Partial<StructuredModel> = {}, over: Partial<GatewayDeps> = {}) {
  const entries: WorkLogEntry[] = [];
  let tick = 0;
  const deps: GatewayDeps = {
    mode: "live",
    model: { generate: vi.fn(), ...model } as StructuredModel,
    recordings: bundledRecordings,
    workLog: {
      append: async (entry) => {
        entries.push(entry);
        return `run-${entries.length}`;
      },
    },
    now: () => (tick += 250),
    ...over,
  };
  return { deps, entries };
}

describe("runAiFeature", () => {
  it("calls Claude, logs the run with its tokens and cost, and returns the answer", async () => {
    const usage = { ...usageOf(attempt({ inputTokens: 150, outputTokens: 60 })), thinkingTokens: 20 };
    const generate = vi.fn().mockResolvedValue({
      data: { reply: "Received." },
      usage,
      servedModel: PROVIDER_MODELS.opus,
      servedByFallback: false,
    });
    const { deps, entries } = setup({ generate });

    const result = await runAiFeature(testCall, {}, ctx, deps);

    expect(result).toMatchObject({ ok: true, runId: "run-1", output: { reply: "Received." } });
    const req = generate.mock.calls[0]?.[0];
    expect(req.binding).toEqual({ provider: "anthropic", model: PROVIDER_MODELS.opus, effort: "low" });
    expect(req.maxTokens).toBe(4000);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      workspaceId: "ws-1",
      userId: "user-1",
      userLabel: "Dana Whitfield",
      feature: "test_call",
      matterId: null,
      source: "live",
      recording: null,
      status: "succeeded",
      requestedModel: PROVIDER_MODELS.opus,
      model: PROVIDER_MODELS.opus,
      effort: "low",
      inputTokens: 150,
      outputTokens: 60,
      thinkingTokens: 20,
      // 150 × $4 + 60 × $20 per million.
      costUsd: 0.0018,
      latencyMs: 250,
      fellBack: false,
      request: "Run a test call",
      output: { reply: "Received." },
      error: null,
    });
    expect(entries[0]?.attempts).toEqual([{ ...usage.attempts[0], costUsd: 0.0018 }]);
  });

  it("logs a refusal with what it still cost, and gives the person a plain message", async () => {
    const usage = usageOf(attempt({ inputTokens: 200, outputTokens: 10 }));
    const generate = vi.fn().mockRejectedValue(
      new BrainError("Model declined the request", "refusal", { usage, servedModel: PROVIDER_MODELS.opus }),
    );
    const { deps, entries } = setup({ generate });

    const result = await runAiFeature(testCall, {}, ctx, deps);

    expect(result).toMatchObject({ ok: false, runId: "run-1", message: expect.stringMatching(/couldn't complete/) });
    expect(entries[0]).toMatchObject({ status: "refused", costUsd: 0.001, output: null, error: "Model declined the request" });
  });

  it("logs a failed request even when nothing was spent", async () => {
    const generate = vi.fn().mockRejectedValue(new BrainError("Model request failed", "provider"));
    const { deps, entries } = setup({ generate });

    const result = await runAiFeature(testCall, {}, ctx, deps);

    expect(result.ok).toBe(false);
    expect(entries[0]).toMatchObject({ status: "failed", costUsd: 0, inputTokens: 0, attempts: [], error: "Model request failed" });
  });

  it("never logs a run twice when the work log itself fails", async () => {
    const generate = vi.fn().mockResolvedValue({
      data: { reply: "Received." },
      usage: usageOf(attempt({ inputTokens: 1 })),
      servedModel: PROVIDER_MODELS.opus,
      servedByFallback: false,
    });
    const append = vi.fn().mockRejectedValue(new Error("database is down"));
    const { deps } = setup({ generate }, { workLog: { append } });

    await expect(runAiFeature(testCall, {}, ctx, deps)).rejects.toThrow("database is down");
    expect(append).toHaveBeenCalledTimes(1);
  });

  it("refuses input the feature doesn't take, before anything runs", async () => {
    const { deps, entries } = setup();
    await expect(runAiFeature(testCall, { extra: true }, ctx, deps)).rejects.toThrow();
    expect(deps.model.generate).not.toHaveBeenCalled();
    expect(entries).toHaveLength(0);
  });

  it("replays the sample as a sample, at no cost, without calling Claude", async () => {
    const { deps, entries } = setup({}, { mode: "replay" });

    const result = await runAiFeature(testCall, {}, ctx, deps);

    expect(result.ok).toBe(true);
    expect(deps.model.generate).not.toHaveBeenCalled();
    expect(entries[0]).toMatchObject({
      source: "sample",
      recording: "test_call@1",
      status: "succeeded",
      costUsd: 0,
      inputTokens: 0,
      latencyMs: 250,
    });
  });

  it("replays a live recording with the tokens and cost it had when recorded", async () => {
    const { deps, entries } = setup({}, { mode: "replay", recordings: memoryRecordings([liveRecording()]) });

    await runAiFeature(testCall, {}, ctx, deps);

    expect(entries[0]).toMatchObject({ source: "replay", inputTokens: 120, outputTokens: 40, costUsd: 0.00128 });
  });

  it("stops before logging when there is no recording, or the recording no longer fits", async () => {
    const empty = setup({}, { mode: "replay", recordings: memoryRecordings([]) });
    await expect(runAiFeature(testCall, {}, ctx, empty.deps)).rejects.toThrow(/No recording for test_call@1/);
    expect(empty.entries).toHaveLength(0);

    const stale = setup({}, { mode: "replay", recordings: memoryRecordings([{ ...liveRecording(), output: { text: "?" } }]) });
    await expect(runAiFeature(testCall, {}, ctx, stale.deps)).rejects.toThrow(/no longer matches/);
    expect(stale.entries).toHaveLength(0);
  });

  it("saves a successful live run for replay when recording, and shrugs off a failed save", async () => {
    const generate = vi.fn().mockResolvedValue({
      data: { reply: "Received." },
      usage: usageOf(attempt({ inputTokens: 100, outputTokens: 30 })),
      servedModel: PROVIDER_MODELS.opus,
      servedByFallback: false,
    });
    const put = vi.fn().mockResolvedValue(undefined);
    const { deps } = setup(
      { generate },
      { recorder: { put, get: async () => undefined }, clock: () => new Date("2026-12-06T09:30:00Z") },
    );

    await runAiFeature(testCall, {}, ctx, deps);
    const saved = put.mock.calls[0]?.[0] as Recording;
    expect(RecordingSchema.parse(saved)).toMatchObject({
      key: "test_call@1",
      origin: "live",
      recordedAt: "2026-12-06T09:30:00.000Z",
      output: { reply: "Received." },
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    put.mockRejectedValueOnce(new Error("disk full"));
    await expect(runAiFeature(testCall, {}, ctx, deps)).resolves.toMatchObject({ ok: true });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("keeps the work log's limits on what it stores", async () => {
    const generate = vi.fn().mockRejectedValue(new BrainError("x".repeat(900), "provider"));
    const { deps, entries } = setup({ generate });
    const longRequest = { ...testCall, request: () => "q".repeat(30_000) };

    await runAiFeature(longRequest, {}, ctx, deps);

    expect(entries[0]?.request).toHaveLength(20_000);
    expect(entries[0]?.error).toHaveLength(500);
  });
});
