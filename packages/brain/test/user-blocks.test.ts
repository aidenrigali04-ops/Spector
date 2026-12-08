import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { BRAIN_PROFILES, FIXED_ROLES, GEMINI_AUDITOR } from "../src/profiles";
import { buildSystemLayers } from "../src/prompt";
import { AnthropicModel } from "../src/providers/anthropic";
import { GeminiModel } from "../src/providers/gemini";
import { userText, type UserBlock } from "../src/providers/types";
import { SpendLedger } from "../src/spend";
import { estimateInputTokens } from "../src/spend/meter";

/** User turns as blocks (brain-review Phase 2): a cacheable prefix in the user turn, and a document sent by file. */

const spend = () => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [] }));
  return new SpendLedger({ file, capUsd: 100 });
};

const schema = z.object({ answer: z.string() });
const system = buildSystemLayers({ rolePlaybook: "# Role\nTest.", evidence: "chat", spectorModel: "fyse", mode: "work", jurisdiction: null });
const okResponse = {
  stop_reason: "end_turn",
  parsed_output: { answer: "ok" },
  content: [],
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 8, cache_creation_input_tokens: 3, iterations: [] },
};

const blocks: UserBlock[] = [
  { type: "text", text: '<document name="Lease">' },
  { type: "file", ref: "file_abc", chars: 40_000 },
  { type: "text", text: "</document>\n<facts>\n</facts>", cache: true },
  { type: "text", text: "<question>\nWhen does it end?\n</question>" },
];

function fakeClient() {
  const parse = vi.fn().mockResolvedValue(okResponse);
  const finalMessage = vi.fn().mockResolvedValue(okResponse);
  const stream = vi.fn().mockReturnValue({ on: vi.fn(), finalMessage });
  const client = { beta: { messages: { parse, stream } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
  return { client, parse, stream };
}

describe("user turns as blocks", () => {
  it("sends each block in order, a file as a document by its file id, and a cache mark only where asked", async () => {
    const { client, parse } = fakeClient();
    await new AnthropicModel(client, spend()).generate({ binding: BRAIN_PROFILES.fyse.composer, system, user: blocks, schema });
    const content = parse.mock.calls[0]?.[0].messages[0].content;
    expect(content).toEqual([
      { type: "text", text: '<document name="Lease">' },
      { type: "document", source: { type: "file", file_id: "file_abc" } },
      { type: "text", text: "</document>\n<facts>\n</facts>", cache_control: { type: "ephemeral" } },
      { type: "text", text: "<question>\nWhen does it end?\n</question>" },
    ]);
  });

  it("keeps a plain string turn a string", async () => {
    const { client, parse } = fakeClient();
    await new AnthropicModel(client, spend()).generate({ binding: FIXED_ROLES.router, system, user: "q", schema });
    expect(parse.mock.calls[0]?.[0].messages[0].content).toBe("q");
  });

  it("sends free text with the same blocks", async () => {
    const { client, stream } = fakeClient();
    await new AnthropicModel(client, spend()).generateText({ binding: BRAIN_PROFILES.fyse.composer, system, user: blocks });
    expect(stream.mock.calls[0]?.[0].messages[0].content[1]).toEqual({ type: "document", source: { type: "file", file_id: "file_abc" } });
  });

  it("reports cache writes with the usage", async () => {
    const { client } = fakeClient();
    const r = await new AnthropicModel(client, spend()).generate({ binding: FIXED_ROLES.router, system, user: "q", schema });
    expect(r.usage.cacheWriteTokens).toBe(3);
  });

  it("streams a structured answer whose output budget is too large to wait for in one response", async () => {
    const { client, parse, stream } = fakeClient();
    const r = await new AnthropicModel(client, spend()).generate({ binding: BRAIN_PROFILES["anton-3"].composer, system, user: blocks, schema, maxTokens: 32_000 });
    expect(parse).not.toHaveBeenCalled();
    expect(stream).toHaveBeenCalledTimes(1);
    const params = stream.mock.calls[0]?.[0];
    expect(params.max_tokens).toBe(32_000);
    expect(params.output_config.format).toBeDefined();
    expect(r.data).toEqual({ answer: "ok" });
  });

  it("estimates a file by its length, so the spend reservation covers the document", () => {
    const withFile = estimateInputTokens({ system, user: blocks, schema });
    const without = estimateInputTokens({ system, user: blocks.filter((b) => b.type === "text"), schema });
    expect(withFile - without).toBeGreaterThanOrEqual(40_000 / 2);
  });

  it("userText joins the text blocks with new lines and leaves files out", () => {
    expect(userText("plain")).toBe("plain");
    expect(userText(blocks)).toBe('<document name="Lease">\n</document>\n<facts>\n</facts>\n<question>\nWhen does it end?\n</question>');
  });
});

describe("the auditor's provider", () => {
  it("flattens text blocks, and refuses a file it can't read", async () => {
    process.env.GEMINI_AUDITOR_MODEL = "gemini-test-model";
    const generateContent = vi.fn().mockResolvedValue({ text: '{"answer":"ok"}', usageMetadata: { promptTokenCount: 3 } });
    const client = { models: { generateContent } } as unknown as ConstructorParameters<typeof GeminiModel>[0];
    const gemini = new GeminiModel(client, spend());
    const text: UserBlock[] = [{ type: "text", text: "a", cache: true }, { type: "text", text: "b" }];
    await gemini.generate({ binding: GEMINI_AUDITOR, system, user: text, schema });
    expect(generateContent.mock.calls[0]?.[0].contents).toBe("a\nb");
    await expect(gemini.generate({ binding: GEMINI_AUDITOR, system, user: blocks, schema })).rejects.toMatchObject({ code: "config" });
  });
});
