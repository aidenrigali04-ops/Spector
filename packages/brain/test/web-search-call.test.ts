import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { FIXED_ROLES, WEB_SEARCH_USD_PER_REQUEST } from "../src/profiles";
import { buildSystemLayers } from "../src/prompt";
import { AnthropicModel } from "../src/providers/anthropic";
import { SpendLedger } from "../src/spend";
import { watchSettlements, type SettledSpend } from "../src/spend/meter";

/** A free-text call that may search the web: the tool is sent, and each search's fee is metered beside the tokens. */

const spend = () => {
  const file = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 100, calls: [], reservations: [], history: [] }));
  return new SpendLedger({ file, capUsd: 100 });
};
const system = buildSystemLayers({ rolePlaybook: "# Role\nTest.", evidence: "chat", spectorModel: "auto", mode: "work", jurisdiction: null });

function fakeClient(usage: Record<string, unknown>, stop = "end_turn") {
  const message = { stop_reason: stop, content: [{ type: "text", text: "A v. B | 1 U.S. 1" }], usage: { input_tokens: 1000, output_tokens: 100, iterations: [], ...usage } };
  const stream = vi.fn().mockReturnValue({ on: vi.fn(), finalMessage: vi.fn().mockResolvedValue(message) });
  const client = { beta: { messages: { parse: vi.fn(), stream } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
  return { client, stream };
}
async function settled(run: () => Promise<unknown>): Promise<SettledSpend[]> {
  const seen: SettledSpend[] = [];
  await watchSettlements((s) => seen.push(s), run);
  return seen;
}

describe("a free-text call with web search", () => {
  it("sends the search tool with its limit, and charges each search run beside the tokens", async () => {
    const { client, stream } = fakeClient({ server_tool_use: { web_search_requests: 2 } });
    const model = new AnthropicModel(client, spend());
    const [withSearch] = await settled(() => model.generateText({ binding: FIXED_ROLES.extractor, system, user: "q", webSearch: { maxUses: 2 } }));
    expect(stream.mock.calls[0]?.[0].tools).toEqual([{ type: "web_search_20260318", name: "web_search", max_uses: 2 }]);

    const plain = fakeClient({});
    const [without] = await settled(() => new AnthropicModel(plain.client, spend()).generateText({ binding: FIXED_ROLES.extractor, system, user: "q" }));
    expect(plain.stream.mock.calls[0]?.[0].tools).toBeUndefined();
    expect(withSearch!.usd - without!.usd).toBeCloseTo(2 * WEB_SEARCH_USD_PER_REQUEST, 6);
  });

  it("charges nothing for searches that were allowed but not run, and returns a paused turn's text", async () => {
    const { client } = fakeClient({ server_tool_use: { web_search_requests: 0 } }, "pause_turn");
    const plain = fakeClient({});
    const model = new AnthropicModel(client, spend());
    let text = "";
    const [a] = await settled(async () => {
      ({ text } = await model.generateText({ binding: FIXED_ROLES.extractor, system, user: "q", webSearch: { maxUses: 2 } }));
    });
    const [b] = await settled(() => new AnthropicModel(plain.client, spend()).generateText({ binding: FIXED_ROLES.extractor, system, user: "q" }));
    expect(a!.usd).toBeCloseTo(b!.usd, 9);
    expect(text).toBe("A v. B | 1 U.S. 1");
  });

  it("returns only the text written after the last search's results", async () => {
    const message = {
      stop_reason: "end_turn",
      content: [
        { type: "text", text: "I'll look for Roe v. Wade first. " },
        { type: "server_tool_use", id: "s1", name: "web_search", input: {} },
        { type: "web_search_tool_result", tool_use_id: "s1", content: [] },
        { type: "text", text: "A v. B | 1 U.S. 1 | 1801" },
      ],
      usage: { input_tokens: 1000, output_tokens: 100, iterations: [], server_tool_use: { web_search_requests: 1 } },
    };
    const stream = vi.fn().mockReturnValue({ on: vi.fn(), finalMessage: vi.fn().mockResolvedValue(message) });
    const client = { beta: { messages: { parse: vi.fn(), stream } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0];
    const { text } = await new AnthropicModel(client, spend()).generateText({ binding: FIXED_ROLES.extractor, system, user: "q", webSearch: { maxUses: 2 } });
    expect(text).toBe("A v. B | 1 U.S. 1 | 1801");
  });
});
