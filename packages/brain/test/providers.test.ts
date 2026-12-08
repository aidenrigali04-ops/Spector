import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR } from "../src/profiles";
import { AnthropicModel } from "../src/providers/anthropic";
import { GeminiModel, resolveModelId } from "../src/providers/gemini";
import { BrainError } from "../src/providers/types";
import { buildSystemLayers } from "../src/prompt";
import { SpendLedger } from "../src/spend";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A ledger with room to spare: these tests are about the request, not the cap (see spend-ledger.test.ts). */
const spend = () => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [] }));
  return new SpendLedger({ file, capUsd: 100 });
};

const schema = z.object({ answer: z.string() });
const system = buildSystemLayers({ rolePlaybook: "# Role\nTest.", evidence: "chat", spectorModel: "fyse", mode: "work", jurisdiction: null });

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
    const r = await new AnthropicModel(client, spend()).generate({ binding: BRAIN_PROFILES.sylis.composer, system, user: "q", schema });

    expect(r.data).toEqual({ answer: "ok" });
    expect(r.usage.cacheReadTokens).toBe(8);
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
    await new AnthropicModel(client, spend()).generate({ binding: FIXED_ROLES.router, system, user: "q", schema });
    expect(parse.mock.calls[0]?.[0].fallbacks).toBeUndefined();
  });

  it("turns refusals, truncation and unparseable output into typed errors", async () => {
    for (const [stop_reason, code] of [
      ["refusal", "refusal"],
      ["max_tokens", "truncated"],
    ] as const) {
      const { client } = fakeAnthropic({ ...okResponse, stop_reason });
      await expect(
        new AnthropicModel(client, spend()).generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: "q", schema }),
      ).rejects.toMatchObject({ code });
    }
    const { client } = fakeAnthropic({ ...okResponse, parsed_output: null });
    await expect(
      new AnthropicModel(client, spend()).generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: "q", schema }),
    ).rejects.toBeInstanceOf(BrainError);
  });
});

describe("GeminiModel", () => {
  it("requests JSON-schema output and validates it", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"answer":"ok"}', usageMetadata: { promptTokenCount: 3 } });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];

    const r = await new GeminiModel(client, spend()).generate({ binding: GEMINI_AUDITOR, system, user: "q", schema });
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
      new GeminiModel(client, spend()).generate({ binding: GEMINI_AUDITOR, system, user: "q", schema }),
    ).rejects.toMatchObject({ code: "unparseable" });
  });

  it("fails loudly when the auditor model is not configured", () => {
    delete process.env.GEMINI_AUDITOR_MODEL;
    expect(() => resolveModelId("env:GEMINI_AUDITOR_MODEL")).toThrow(BrainError);
  });
});
