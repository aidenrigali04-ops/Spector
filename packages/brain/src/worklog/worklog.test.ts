import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR, PROVIDER_MODELS } from "../profiles";
import { AnthropicModel, NONSTREAMED_MAX_TOKENS } from "../providers/anthropic";
import { BrainError, type StructuredModel, type StructuredRequest, type StructuredResult } from "../providers/types";
import { SpendLedger, watchSettlements, type SettledSpend } from "../spend";
import { meteredCall } from "../spend/meter";
import {
  loggedModel,
  MemoryWorkLogSink,
  resetWorkLogWarning,
  PRODUCT_PURPOSE,
  WORK_PURPOSES,
  withCallContext,
  type WorkLogEntry,
  type WorkLogSink,
} from "./index";

/** The terms `@spector/core`'s provider test refuses, plus every provider model id. */
const PROVIDER_TERMS = /claude|anthropic|gemini|google|openai|gpt|opus|sonnet|haiku|fable|mythos/i;
const MODEL_IDS = Object.values(PROVIDER_MODELS);

const schema = z.object({ answer: z.string() });
const req = (over: Partial<StructuredRequest<{ answer: string }>> = {}): StructuredRequest<{ answer: string }> => ({
  binding: BRAIN_PROFILES.sylis.composer,
  system: [{ name: "t", text: "You are a test.", cache: true }],
  user: "the question, never logged",
  schema,
  maxTokens: 1000,
  context: { purpose: "compose" },
  ...over,
});
const okResult: StructuredResult<{ answer: string }> = {
  data: { answer: "the answer, never logged" },
  usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 },
  servedByFallback: false,
};
const fixed = (result = okResult): StructuredModel => ({ generate: async <T>() => result as unknown as StructuredResult<T> });
const failing = (err: unknown): StructuredModel => ({
  generate: async () => {
    throw err;
  },
});
const clock = () => {
  let t = Date.parse("2026-12-07T09:00:00.000Z");
  return () => new Date((t += 250));
};

const ledgerFile = () => {
  const file = join(mkdtempSync(join(tmpdir(), "worklog-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 1000, calls: [], reservations: [], history: [] }));
  return file;
};
const okResponse = {
  stop_reason: "end_turn",
  parsed_output: { answer: "ok" },
  usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 400, iterations: [] },
};
const fakeClient = (parse: ReturnType<typeof vi.fn>) =>
  ({ beta: { messages: { parse } } }) as unknown as ConstructorParameters<typeof AnthropicModel>[0];


/**
 * Every `.generate(...)` call in `text` that does not name a purpose from the list. A wrapper passing on its
 * own `req` (or `{ ...req, ... }`) is exempt: the request it passes was built, and named, by its caller.
 */
function unnamedModelCalls(text: string): string[] {
  const out: string[] = [];
  for (const call of [".generate(", ".generateText("]) for (let i = text.indexOf(call); i >= 0; i = text.indexOf(call, i + 1)) {
    let depth = 0;
    let end = i + call.length - 1;
    for (; end < text.length; end++) {
      if (text[end] === "(") depth++;
      else if (text[end] === ")" && --depth === 0) break;
    }
    const arg = text.slice(i + call.length, end).trim();
    if (arg === "req" || /^\{\s*\.\.\.req\b/.test(arg)) continue;
    const purpose = /purpose:\s*"([a-z_]+)"/.exec(arg)?.[1];
    if (!purpose || !(WORK_PURPOSES as readonly string[]).includes(purpose)) out.push(arg.slice(0, 80));
  }
  return out;
}

afterEach(() => {
  vi.restoreAllMocks();
  resetWorkLogWarning();
});

describe("1. call context: the purpose list", () => {
  it("is a closed list of product stage names, naming no provider or model", () => {
    expect(WORK_PURPOSES.length).toBeGreaterThan(5);
    for (const p of WORK_PURPOSES) {
      expect(p).toMatch(/^[a-z_]+$/);
      expect(p).not.toMatch(PROVIDER_TERMS);
    }
  });

  it("a product's own purposes have the shape the database takes", () => {
    const products = /^(docs|clients|meetings|messages|calendar|agreements|review_tables|invoices)_/;
    const theirs = WORK_PURPOSES.filter((p) => products.test(p));
    expect(theirs).toContain("docs_ask");
    for (const p of theirs) expect(p).toMatch(PRODUCT_PURPOSE);
  });

  it("every model call in packages/brain/src names its purpose from the list (outside the provider files)", () => {
    const root = join(import.meta.dirname, "..");
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) {
          if (n !== "providers") walk(p);
        } else if (/\.ts$/.test(n) && !/\.test\.ts$/.test(n)) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(20);
    const missing = files.flatMap((f) => unnamedModelCalls(readFileSync(f, "utf8")).map((c) => `${f}: ${c}`));
    expect(missing).toEqual([]);
  });

  it("the scan catches a request built elsewhere and passed on, and passes a wrapper's own `req`", () => {
    expect(unnamedModelCalls("const r = { binding: B, user };\nawait model.generate(r);")).toHaveLength(1);
    expect(unnamedModelCalls("await model.generate({ ...request, binding: B })")).toHaveLength(1);
    expect(unnamedModelCalls('await model.generate({ binding: B, context: { purpose: "nonsense" } })')).toHaveLength(1);
    expect(unnamedModelCalls('await model.generate({ ...request, context: { purpose: "route" } })')).toEqual([]);
    expect(unnamedModelCalls("return model.generate(req);\nmodel.generate({ ...req, signal })")).toEqual([]);
    expect(unnamedModelCalls("await model.generateText({ binding: B, user })")).toHaveLength(1);
    expect(unnamedModelCalls('await model.generateText({ binding: B, context: { purpose: "chat_general" } })')).toEqual([]);
  });

  it("the request's context is optional: a request without one still runs", async () => {
    const { context: _drop, ...bare } = req();
    const sink = new MemoryWorkLogSink();
    await loggedModel(fixed(), sink).generate(bare);
    expect(sink.entries[0]!.purpose).toBe("unspecified");
  });

  it("withCallContext adds the app's ids to every request and keeps the caller's purpose", async () => {
    const seen: unknown[] = [];
    const inner: StructuredModel = {
      generate: async <T>(r: StructuredRequest<T>) => {
        seen.push(r.context);
        return okResult as unknown as StructuredResult<T>;
      },
    };
    const binding = req().binding;
    await withCallContext(inner, { firmId: "f", memberId: "m", matterId: "x", conversationId: "c" }).generate(req({ binding }));
    expect(seen).toEqual([{ purpose: "compose", firmId: "f", memberId: "m", matterId: "x", conversationId: "c" }]);
  });
});

describe("2-3. loggedModel: one entry per call", () => {
  it("records a successful call and returns its result unchanged", async () => {
    const sink = new MemoryWorkLogSink();
    const model = loggedModel(fixed(), sink, clock());
    const r = await model.generate(
      req({ context: { purpose: "compose", firmId: "f1", memberId: "m1", matterId: "x1", runId: "run_1", conversationId: "c1" } }),
    );
    expect(r).toBe(okResult);
    expect(sink.entries).toEqual<WorkLogEntry[]>([
      {
        at: "2026-12-07T09:00:00.250Z",
        purpose: "compose",
        firmId: "f1",
        memberId: "m1",
        matterId: "x1",
        runId: "run_1",
        conversationId: "c1",
        tier: "top",
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 2,
        cacheWriteTokens: 0,
        costUsd: 0,
        durationMs: 250,
        firstTokenMs: null,
        servedByFallback: false,
        outcome: "ok",
      },
    ]);
  });

  it("records the cache writes the ledger settled, and no first-token time for a structured call", async () => {
    const inner = new AnthropicModel(fakeClient(vi.fn().mockResolvedValue(okResponse)), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    await loggedModel(inner, sink).generate(req());
    expect(sink.entries[0]).toMatchObject({ cacheReadTokens: 2000, cacheWriteTokens: 400, firstTokenMs: null });
  });

  it("without a settled line (fixture mode), the cache writes come from the result's usage", async () => {
    const sink = new MemoryWorkLogSink();
    await loggedModel(fixed({ ...okResult, usage: { ...okResult.usage, cacheWriteTokens: 7 } }), sink).generate(req());
    expect(sink.entries[0]!.cacheWriteTokens).toBe(7);
  });

  it("records a failure with its BrainError code and rethrows the same error", async () => {
    const sink = new MemoryWorkLogSink();
    const err = new BrainError("no", "refusal");
    await expect(loggedModel(failing(err), sink, clock()).generate(req())).rejects.toBe(err);
    expect(sink.entries).toHaveLength(1);
    expect(sink.entries[0]).toMatchObject({ outcome: "refusal", costUsd: 0, inputTokens: 0, outputTokens: 0, servedByFallback: false });
  });

  it("records any other failure as error", async () => {
    const sink = new MemoryWorkLogSink();
    const err = new TypeError("boom");
    await expect(loggedModel(failing(err), sink).generate(req())).rejects.toBe(err);
    expect(sink.entries[0]!.outcome).toBe("error");
  });

  it("names the tier for the auditor role by its ledger name (its model's: mid while it runs on Sonnet)", async () => {
    const sink = new MemoryWorkLogSink();
    await loggedModel(fixed(), sink).generate(req({ binding: FIXED_ROLES.auditor, context: { purpose: "support_audit" } }));
    expect(sink.entries[0]).toMatchObject({ tier: "mid", purpose: "support_audit" });
    await loggedModel(fixed(), sink).generate(req({ binding: GEMINI_AUDITOR, context: { purpose: "support_audit" } }));
    expect(sink.entries[1]).toMatchObject({ tier: "auditor", purpose: "support_audit" });
  });

  it("records the fallback flag", async () => {
    const sink = new MemoryWorkLogSink();
    await loggedModel(fixed({ ...okResult, servedByFallback: true }), sink).generate(req());
    expect(sink.entries[0]!.servedByFallback).toBe(true);
  });

  it("never holds the prompt, the answer, a provider name or a model id", async () => {
    const sink = new MemoryWorkLogSink();
    const model = loggedModel(fixed(), sink);
    for (const binding of [...Object.values(FIXED_ROLES), ...Object.values(BRAIN_PROFILES).map((p) => p.composer)]) {
      await model.generate(req({ binding }));
    }
    await loggedModel(failing(new Error("claude-opus-5-5 said no")), sink).generate(req()).catch(() => undefined);
    const text = JSON.stringify(sink.entries);
    expect(text).not.toMatch(PROVIDER_TERMS);
    for (const id of MODEL_IDS) expect(text).not.toContain(id);
    expect(text).not.toContain("never logged");
    expect(text).not.toContain("You are a test");
  });
});

describe("3. cost: the number the spend ledger settled", () => {
  it("meteredCall reports what it settled to a watcher, and nothing outside one", async () => {
    const ledger = new SpendLedger({ file: ledgerFile(), capUsd: 100 });
    const seen: SettledSpend[] = [];
    const estimate = { inputTokens: 10, outputTokens: 10, cacheWrite: false, fallbackAttempts: 0 };
    const usage = [{ inputTokens: 1000, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 }];
    await watchSettlements(
      (s) => seen.push(s),
      () => meteredCall(ledger, { model: PROVIDER_MODELS.sonnet, estimate }, async () => "r", () => usage),
    );
    await meteredCall(ledger, { model: PROVIDER_MODELS.sonnet, estimate }, async () => "r", () => usage);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.key).toBe("mid");
    expect(seen[0]!.usd).toBeCloseTo(0.012, 9);
  });

  it("an unbilled failure reports 0; a possibly billed one, the worst case it charged", async () => {
    const ledger = new SpendLedger({ file: ledgerFile(), capUsd: 100 });
    const seen: SettledSpend[] = [];
    const estimate = { inputTokens: 1000, outputTokens: 1000, cacheWrite: false, fallbackAttempts: 0 };
    const fail = (status: number) => () => Promise.reject(Object.assign(new Error("x"), { status }));
    await watchSettlements(
      (s) => seen.push(s),
      async () => {
        await meteredCall(ledger, { model: PROVIDER_MODELS.sonnet, estimate }, fail(400), () => []).catch(() => undefined);
        await meteredCall(ledger, { model: PROVIDER_MODELS.sonnet, estimate }, fail(500), () => []).catch(() => undefined);
      },
    );
    expect(seen.map((s) => s.usd)).toEqual([0, (1000 * 2 + 1000 * 10) / 1_000_000]);
  });

  it("an entry's cost equals the ledger's settled line for that call", async () => {
    const file = ledgerFile();
    const inner = new AnthropicModel(fakeClient(vi.fn().mockResolvedValue(okResponse)), new SpendLedger({ file, capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    await loggedModel(inner, sink).generate(req());
    const calls = (JSON.parse(readFileSync(file, "utf8")) as { calls: Array<{ usd: number; key: string }> }).calls;
    expect(calls).toHaveLength(1);
    expect(sink.entries[0]!.costUsd).toBe(calls[0]!.usd);
    expect(sink.entries[0]!.tier).toBe(calls[0]!.key);
    expect(sink.entries[0]!.costUsd).toBeGreaterThan(0);
  });

  it("a failed live call carries the worst case the ledger charged", async () => {
    const file = ledgerFile();
    const parse = vi.fn().mockRejectedValue(Object.assign(new Error("server"), { status: 500 }));
    const inner = new AnthropicModel(fakeClient(parse), new SpendLedger({ file, capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    await expect(loggedModel(inner, sink).generate(req())).rejects.toBeDefined();
    const calls = (JSON.parse(readFileSync(file, "utf8")) as { calls: Array<{ usd: number }> }).calls;
    expect(sink.entries[0]!.costUsd).toBe(calls[0]!.usd);
    expect(sink.entries[0]!.outcome).not.toBe("ok");
  });

  it("concurrent calls each get their own cost", async () => {
    const file = ledgerFile();
    const ledger = new SpendLedger({ file, capUsd: 100 });
    const inner = new AnthropicModel(fakeClient(vi.fn().mockResolvedValue(okResponse)), ledger);
    const sink = new MemoryWorkLogSink();
    const model = loggedModel(inner, sink);
    await Promise.all([model.generate(req()), model.generate(req({ binding: FIXED_ROLES.router, context: { purpose: "route" } }))]);
    const byPurpose = Object.fromEntries(sink.entries.map((e) => [e.purpose, e]));
    expect(byPurpose.compose!.tier).toBe("top");
    expect(byPurpose.route!.tier).toBe("small");
    expect(byPurpose.compose!.costUsd).toBeGreaterThan(byPurpose.route!.costUsd);
  });
});

describe("4. logging never changes a call's result", () => {
  it("a sink that throws: the answer still returns, one console line for the first loss (run id only), a count on flush", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sink: WorkLogSink = {
      record: () => {
        throw new Error("database down: secret detail");
      },
    };
    const model = loggedModel(fixed(), sink);
    const ctx = { purpose: "compose" as const, runId: "run_9", matterId: "matter-secret" };
    expect(await model.generate(req({ context: ctx }))).toBe(okResult);
    expect(await model.generate(req({ context: ctx }))).toBe(okResult);
    expect(error).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(error.mock.calls[0]);
    expect(line).toContain("run_9");
    expect(line).not.toContain("secret");
    await model.flush();
    // The second lost row is counted and summed up on flush.
    expect(error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(error.mock.calls[1])).not.toContain("secret");
  });

  it("a sink that rejects: the error from the model is still the one thrown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const err = new BrainError("t", "truncated");
    const sink: WorkLogSink = { record: () => Promise.reject(new Error("x")) };
    const model = loggedModel(failing(err), sink);
    await expect(model.generate(req())).rejects.toBe(err);
    await model.flush();
  });

  it("a slow sink never delays the answer; flush waits for it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const sink: WorkLogSink = { record: () => gate };
    const model = loggedModel(fixed(), sink);
    expect(await model.generate(req())).toBe(okResult);
    let flushed = false;
    const f = model.flush().then(() => (flushed = true));
    await Promise.resolve();
    expect(flushed).toBe(false);
    release();
    await f;
    expect(flushed).toBe(true);
  });
});

describe("round 1 fixes", () => {
  it("an aborted call is recorded as stopped, whatever the provider wrapped it in", async () => {
    const sink = new MemoryWorkLogSink();
    const ac = new AbortController();
    ac.abort();
    const err = new BrainError("wrapped abort", "provider");
    await expect(loggedModel(failing(err), sink).generate(req({ signal: ac.signal }))).rejects.toBe(err);
    expect(sink.entries[0]!.outcome).toBe("stopped");
  });

  it("when the ledger can't write the actual cost, the reported cost is the worst case it still holds", async () => {
    const estimate = { inputTokens: 1000, outputTokens: 1000, cacheWrite: false, fallbackAttempts: 0 };
    const worst = (1000 * 2 + 1000 * 10) / 1_000_000;
    const broken = {
      reserve: async () => ({ id: "r", key: "mid", atMs: 0, usd: worst, pid: 1 }),
      settle: async () => {
        throw new Error("disk full");
      },
      release: async () => {
        throw new Error("disk full");
      },
    } as unknown as SpendLedger;
    const seen: SettledSpend[] = [];
    const usage = [{ inputTokens: 10, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 }];
    await watchSettlements(
      (s) => seen.push(s),
      async () => {
        await meteredCall(broken, { model: PROVIDER_MODELS.sonnet, estimate }, async () => "r", () => usage);
        await meteredCall(broken, { model: PROVIDER_MODELS.sonnet, estimate }, () => Promise.reject(Object.assign(new Error("x"), { status: 400 })), () => []).catch(
          () => undefined,
        );
      },
    );
    expect(seen.map((s) => s.usd)).toEqual([worst, worst]);
  });

  it("if building the entry throws, the call's own result or error still wins", async () => {
    let calls = 0;
    const flaky = () => {
      if (++calls % 2 === 0) throw new Error("clock broke");
      return new Date();
    };
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await loggedModel(fixed(), new MemoryWorkLogSink(), flaky).generate(req())).toBe(okResult);
    const err = new BrainError("t", "truncated");
    await expect(loggedModel(failing(err), new MemoryWorkLogSink(), flaky).generate(req())).rejects.toBe(err);
  });

  it("after the first lost row, later ones are counted and summed up in one line on flush", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const sink: WorkLogSink = { record: () => Promise.reject(new Error("down")) };
    const model = loggedModel(fixed(), sink);
    for (let i = 0; i < 4; i++) await model.generate(req({ context: { purpose: "compose", runId: "run_c" } }));
    await model.flush();
    expect(error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(error.mock.calls[1])).toContain("3");
    await model.flush();
    expect(error).toHaveBeenCalledTimes(2);
  });
});

describe("free text (chat phase 1): metered and logged like a structured call", () => {
  type Listener = (...args: unknown[]) => void;
  /** A fake SDK stream: plays `deltas` (and a fallback block before `restartAt`), then resolves with `message`. */
  const fakeStream = (message: unknown, deltas: string[] = [], opts: { restartAt?: number; fail?: unknown } = {}) =>
    vi.fn((_params: unknown, o: { signal?: AbortSignal }) => {
      const on: Record<string, Listener[]> = {};
      const stream = {
        on(event: string, l: Listener) {
          (on[event] ??= []).push(l);
          return stream;
        },
        async finalMessage() {
          for (const [i, d] of deltas.entries()) {
            if (i === opts.restartAt) for (const l of on.streamEvent ?? []) l({ type: "content_block_start", content_block: { type: "fallback" } });
            if (o.signal?.aborted) throw new Error("Request was aborted.");
            for (const l of on.text ?? []) l(d, "");
            await Promise.resolve();
          }
          if (opts.fail) throw opts.fail;
          return message;
        },
      };
      return stream;
    });
  const textClient = (stream: ReturnType<typeof fakeStream>) =>
    ({ beta: { messages: { parse: vi.fn(), stream } } }) as unknown as ConstructorParameters<typeof AnthropicModel>[0];
  const message = (over: Record<string, unknown> = {}) => ({
    stop_reason: "end_turn",
    content: [{ type: "thinking", thinking: "" }, { type: "text", text: "Hello there." }],
    usage: { input_tokens: 40, output_tokens: 12, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ...over,
  });
  const textReq = (over: Record<string, unknown> = {}) => ({
    binding: BRAIN_PROFILES.sylis.composer,
    system: [{ name: "t", text: "You are a test.", cache: true }],
    user: "the question, never logged",
    maxTokens: 1000,
    context: { purpose: "chat_general" as const },
    ...over,
  });

  it("streams each delta, returns the final text, settles in the ledger and logs one entry", async () => {
    const file = ledgerFile();
    const stream = fakeStream(message(), ["Hello ", "there."]);
    const inner = new AnthropicModel(textClient(stream), new SpendLedger({ file, capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    const seen: string[] = [];
    const r = await loggedModel(inner, sink).generateText!(textReq({ onText: (d: string) => seen.push(d) }));
    expect(seen).toEqual(["Hello ", "there."]);
    expect(r).toMatchObject({ text: "Hello there.", usage: { inputTokens: 40, outputTokens: 12 }, servedByFallback: false });
    const params = stream.mock.calls[0]![0] as Record<string, unknown>;
    expect(params).toMatchObject({ thinking: { type: "adaptive" }, output_config: { effort: BRAIN_PROFILES.sylis.composer.effort }, max_tokens: 1000 });
    expect(params).not.toHaveProperty("output_config.format");
    const calls = (JSON.parse(readFileSync(file, "utf8")) as { calls: Array<{ usd: number }> }).calls;
    expect(calls).toHaveLength(1);
    expect(sink.entries).toHaveLength(1);
    expect(sink.entries[0]).toMatchObject({ purpose: "chat_general", outcome: "ok", costUsd: calls[0]!.usd });
    expect(JSON.stringify(sink.entries[0])).not.toContain("Hello");
  });

  it("records the time to the first text, from the call's start", async () => {
    const stream = fakeStream(message(), ["Hello ", "there."]);
    const inner = new AnthropicModel(textClient(stream), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    const seen: string[] = [];
    // The clock moves 250 ms each time it is read: at the start, at the first delta, at the end.
    await loggedModel(inner, sink, clock()).generateText!(textReq({ onText: (d: string) => seen.push(d) }));
    expect(seen).toEqual(["Hello ", "there."]);
    expect(sink.entries[0]).toMatchObject({ firstTokenMs: 250, durationMs: 500 });
  });

  it("records the time to the first text of a streamed structured answer (a compose over the non-streamed budget)", async () => {
    const answer = message({ parsed_output: { answer: "ok" }, content: [{ type: "text", text: '{"answer":"ok"}' }] });
    const stream = fakeStream(answer, ['{"answer"', ':"ok"}']);
    const inner = new AnthropicModel(textClient(stream), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    // The clock moves 250 ms each time it is read: at the start, at the first delta, at the end.
    const r = await loggedModel(inner, sink, clock()).generate(req({ maxTokens: NONSTREAMED_MAX_TOKENS + 1 }));
    expect(r.data).toEqual({ answer: "ok" });
    expect(sink.entries[0]).toMatchObject({ purpose: "compose", firstTokenMs: 250, durationMs: 500 });
  });

  it("streams a structured answer under the non-streamed budget when asked to (a Quick chat answer shown as written)", async () => {
    const answer = message({ parsed_output: { answer: "ok" }, content: [{ type: "text", text: '{"answer":"ok"}' }] });
    const stream = fakeStream(answer, ['{"answer"', ':"ok"}'], { restartAt: 1 });
    const inner = new AnthropicModel(textClient(stream), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    const seen: string[] = [];
    const r = await loggedModel(inner, sink, clock()).generate(
      req({ maxTokens: 1000, stream: true, onText: (d: string) => seen.push(d), onRestart: () => seen.push("<restart>") }),
    );
    expect(r.data).toEqual({ answer: "ok" });
    expect(seen).toEqual(['{"answer"', "<restart>", ':"ok"}']);
    expect(stream).toHaveBeenCalledTimes(1);
    expect(sink.entries[0]).toMatchObject({ purpose: "compose", firstTokenMs: 250 });
  });

  it("a structured answer that is not streamed has no first-token time: none arrives before the whole answer", async () => {
    const sink = new MemoryWorkLogSink();
    const inner = new AnthropicModel(fakeClient(vi.fn(async () => okResponse)), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    await loggedModel(inner, sink, clock()).generate(req());
    expect(sink.entries[0]).toMatchObject({ purpose: "compose", firstTokenMs: null });
  });

  it("a stream that never wrote text has no first-token time", async () => {
    const stream = fakeStream(message(), [], { fail: new Error("dropped") });
    const inner = new AnthropicModel(textClient(stream), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    await expect(loggedModel(inner, sink, clock()).generateText!(textReq())).rejects.toThrow();
    expect(sink.entries[0]!.firstTokenMs).toBeNull();
  });

  it("a fallback taking over mid-stream restarts the text; the result is the serving model's text only", async () => {
    const fallback = message({
      content: [
        { type: "text", text: "I can't" },
        { type: "fallback", from: {}, to: {}, trigger: {} },
        { type: "text", text: "Here is the answer." },
      ],
      usage: { input_tokens: 40, output_tokens: 12, iterations: [{ type: "message", input_tokens: 20, output_tokens: 2 }, { type: "fallback_message", input_tokens: 20, output_tokens: 10 }] },
    });
    const events: string[] = [];
    const inner = new AnthropicModel(textClient(fakeStream(fallback, ["I can't", "Here is the answer."], { restartAt: 1 })), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    const r = await inner.generateText(textReq({ onText: (d: string) => events.push(d), onRestart: () => events.push("<restart>") }));
    expect(events).toEqual(["I can't", "<restart>", "Here is the answer."]);
    expect(r).toMatchObject({ text: "Here is the answer.", servedByFallback: true });
  });

  it("a refusal and a cut-off answer throw their BrainError codes, and are logged with them", async () => {
    const sink = new MemoryWorkLogSink();
    const refused = new AnthropicModel(textClient(fakeStream(message({ stop_reason: "refusal" }))), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    await expect(loggedModel(refused, sink).generateText!(textReq())).rejects.toMatchObject({ code: "refusal" });
    const cut = new AnthropicModel(textClient(fakeStream(message({ stop_reason: "max_tokens" }))), new SpendLedger({ file: ledgerFile(), capUsd: 100 }));
    await expect(loggedModel(cut, sink).generateText!(textReq())).rejects.toMatchObject({ code: "truncated" });
    expect(sink.entries.map((e) => e.outcome)).toEqual(["refusal", "truncated"]);
  });

  it("Stop mid-stream: the stream ends, the call is charged its reservation, and the entry says stopped", async () => {
    const file = ledgerFile();
    const ac = new AbortController();
    const inner = new AnthropicModel(textClient(fakeStream(message(), ["one ", "two ", "three"])), new SpendLedger({ file, capUsd: 100 }));
    const sink = new MemoryWorkLogSink();
    const seen: string[] = [];
    const call = loggedModel(inner, sink).generateText!(
      textReq({
        signal: ac.signal,
        onText: (d: string) => {
          seen.push(d);
          if (seen.length === 1) ac.abort();
        },
      }),
    );
    await expect(call).rejects.toBeInstanceOf(BrainError);
    expect(seen).toEqual(["one "]);
    expect(sink.entries[0]).toMatchObject({ purpose: "chat_general", outcome: "stopped" });
    const calls = (JSON.parse(readFileSync(file, "utf8")) as { calls: Array<{ usd: number }> }).calls;
    expect(calls).toHaveLength(1);
    expect(sink.entries[0]!.costUsd).toBe(calls[0]!.usd);
  });

  it("withCallContext adds the app's ids to free-text requests too", async () => {
    const seen: unknown[] = [];
    const inner = { generate: fixed().generate, generateText: async (r: { context?: unknown }) => (seen.push(r.context), { text: "", usage: okResult.usage, servedByFallback: false }) };
    await withCallContext(inner, { firmId: "f", conversationId: "c" }).generateText!(textReq());
    expect(seen).toEqual([{ purpose: "chat_general", firmId: "f", conversationId: "c" }]);
  });
});
