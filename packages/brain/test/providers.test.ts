import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES } from "../src/profiles";
import { AnthropicModel, usageFromAnthropic } from "../src/providers/anthropic";
import { GeminiModel, resolveModelId, usageFromGemini } from "../src/providers/gemini";
import { BrainError } from "../src/providers/types";
import { buildSystemLayers } from "../src/prompt";

const schema = z.object({ answer: z.string() });
const system = buildSystemLayers({ rolePlaybook: "# Role\nTest.", specterModel: "fyse", mode: "work", jurisdiction: null });

function fakeAnthropic(response: Record<string, unknown>) {
  const parse = vi.fn().mockResolvedValue(response);
  const client = { beta: { messages: { parse } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
  return { client, parse };
}

const okResponse = {
  stop_reason: "end_turn",
  parsed_output: { answer: "ok" },
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 8, iterations: [] },
};

describe("AnthropicModel", () => {
  it("sends adaptive thinking, explicit effort, structured output, caching and fallbacks for Opus", async () => {
    const { client, parse } = fakeAnthropic(okResponse);
    const r = await new AnthropicModel(client).generate({ binding: BRAIN_PROFILES.sylis.composer, system, user: "q", schema });

    expect(r.data).toEqual({ answer: "ok" });
    expect(r.usage.cacheReadTokens).toBe(8);
    expect(r.servedModel).toBe("claude-opus-5-5");
    expect(r.servedByFallback).toBe(false);
    const params = parse.mock.calls[0]?.[0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.thinking).toEqual({ type: "adaptive" });
    expect(params.output_config.effort).toBe("xhigh");
    expect(params.output_config.format).toBeDefined();
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.system.some((b: { cache_control?: unknown }) => b.cache_control)).toBe(true);
  });

  it("does not request fallbacks for models that do not support them", async () => {
    const { client, parse } = fakeAnthropic(okResponse);
    await new AnthropicModel(client).generate({ binding: FIXED_ROLES.router, system, user: "q", schema });
    expect(parse.mock.calls[0]?.[0].fallbacks).toBeUndefined();
  });

  it("keeps what a refused request used, so the work log can price it", async () => {
    const { client } = fakeAnthropic({
      ...okResponse,
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber", explanation: null },
      usage: { input_tokens: 900, output_tokens: 0, iterations: null },
    });
    const err = await new AnthropicModel(client)
      .generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: "q", schema })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BrainError);
    expect((err as BrainError).usage?.inputTokens).toBe(900);
    expect((err as BrainError).usage?.attempts[0]?.billed).toBe(false);
    expect((err as BrainError).servedModel).toBe("claude-opus-5-5");
  });

  it("turns refusals, truncation and unparseable output into typed errors", async () => {
    for (const [stop_reason, code] of [
      ["refusal", "refusal"],
      ["max_tokens", "truncated"],
    ] as const) {
      const { client } = fakeAnthropic({ ...okResponse, stop_reason });
      await expect(
        new AnthropicModel(client).generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: "q", schema }),
      ).rejects.toMatchObject({ code });
    }
    const { client } = fakeAnthropic({ ...okResponse, parsed_output: null });
    await expect(
      new AnthropicModel(client).generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: "q", schema }),
    ).rejects.toBeInstanceOf(BrainError);
  });
});

describe("GeminiModel", () => {
  it("requests JSON-schema output and validates it", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"answer":"ok"}', usageMetadata: { promptTokenCount: 3 } });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];

    const r = await new GeminiModel(client).generate({ binding: FIXED_ROLES.auditor, system, user: "q", schema });
    expect(r.data).toEqual({ answer: "ok" });
    const params = generateContent.mock.calls[0]?.[0];
    expect(params.model).toBe("gemini-test-model");
    expect(params.config.responseMimeType).toBe("application/json");
    expect(params.config.responseJsonSchema).toBeDefined();
  });

  it("rejects output that does not match the schema", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"wrong":1}' });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];
    await expect(
      new GeminiModel(client).generate({ binding: FIXED_ROLES.auditor, system, user: "q", schema }),
    ).rejects.toMatchObject({ code: "unparseable" });
  });

  it("fails loudly when the auditor model is not configured", () => {
    delete process.env.GEMINI_AUDITOR_MODEL;
    expect(() => resolveModelId("env:GEMINI_AUDITOR_MODEL")).toThrow(BrainError);
  });
});

type RawUsage = Parameters<typeof usageFromAnthropic>[0];
const OPUS = "claude-opus-5-5";

function raw(over: Record<string, unknown>): RawUsage {
  return {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_creation: null,
    iterations: null,
    output_tokens_details: null,
    ...over,
  } as unknown as RawUsage;
}

function iteration(type: string, model: string | null, input: number, output: number) {
  return {
    type,
    model,
    input_tokens: input,
    output_tokens: output,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_creation: null,
  };
}

const finished = { requestedModel: OPUS, servedModel: OPUS, stopReason: "end_turn", stopDetails: null };

describe("usageFromAnthropic", () => {
  it("reads a single attempt from the top-level counts and splits cache writes by duration", () => {
    const usage = usageFromAnthropic(
      raw({
        input_tokens: 100,
        output_tokens: 40,
        cache_read_input_tokens: 500,
        cache_creation_input_tokens: 300,
        cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 100 },
        output_tokens_details: { thinking_tokens: 25 },
      }),
      finished,
    );
    const counts = { inputTokens: 100, outputTokens: 40, cacheReadTokens: 500, cacheWrite5mTokens: 200, cacheWrite1hTokens: 100 };
    expect(usage).toEqual({ ...counts, thinkingTokens: 25, attempts: [{ model: OPUS, ...counts, billed: true }] });
  });

  it("counts cache writes without a breakdown as 5-minute writes", () => {
    const usage = usageFromAnthropic(raw({ cache_creation_input_tokens: 300 }), finished);
    expect(usage.cacheWrite5mTokens).toBe(300);
    expect(usage.cacheWrite1hTokens).toBe(0);
  });

  it("totals every attempt when a fallback model finished the request", () => {
    const usage = usageFromAnthropic(
      raw({
        input_tokens: 1200,
        output_tokens: 300,
        iterations: [iteration("message", OPUS, 1200, 0), iteration("fallback_message", "claude-opus-5", 1200, 300)],
      }),
      { ...finished, servedModel: "claude-opus-5" },
    );
    expect(usage.inputTokens).toBe(2400);
    expect(usage.outputTokens).toBe(300);
    expect(usage.attempts.map((a) => [a.model, a.billed])).toEqual([
      // The first model declined before answering; the response doesn't say whether that is billed.
      [OPUS, null],
      ["claude-opus-5", true],
    ]);
  });

  it("names the model of an iteration that doesn't report one", () => {
    const usage = usageFromAnthropic(
      raw({ iterations: [iteration("message", null, 10, 0), iteration("fallback_message", null, 10, 5)] }),
      { ...finished, servedModel: "claude-sonnet-5" },
    );
    expect(usage.attempts.map((a) => a.model)).toEqual([OPUS, "claude-sonnet-5"]);
  });

  it("bills a refusal before any output only in the categories the provider bills", () => {
    const billedFor = (category: string | null) =>
      usageFromAnthropic(raw({ input_tokens: 900 }), {
        ...finished,
        stopReason: "refusal",
        stopDetails: { type: "refusal", category, explanation: null } as never,
      }).attempts[0]?.billed;

    for (const category of ["bio", "frontier_llm", "reasoning_extraction"]) expect(billedFor(category)).toBe(true);
    for (const category of ["cyber", "general_harms", null]) expect(billedFor(category)).toBe(false);
  });

  it("bills a refusal that arrived after output had started", () => {
    const usage = usageFromAnthropic(raw({ input_tokens: 900, output_tokens: 120 }), {
      ...finished,
      stopReason: "refusal",
      stopDetails: { type: "refusal", category: "cyber", explanation: null } as never,
    });
    expect(usage.attempts[0]?.billed).toBe(true);
  });
});

describe("usageFromGemini", () => {
  it("maps cached prompt tokens and thinking onto Specter's convention", () => {
    const usage = usageFromGemini("gemini-test-model", {
      promptTokenCount: 1000,
      cachedContentTokenCount: 600,
      toolUsePromptTokenCount: 10,
      candidatesTokenCount: 50,
      thoughtsTokenCount: 30,
    });
    expect(usage).toMatchObject({ inputTokens: 410, cacheReadTokens: 600, outputTokens: 80, thinkingTokens: 30 });
    expect(usage.attempts).toEqual([expect.objectContaining({ model: "gemini-test-model", billed: true })]);
  });
});
