import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRAIN_PROFILES, MODEL_PRICES } from "../profiles";
import { AnthropicModel } from "../providers/anthropic";
import { SpendLedger } from "./index";
import { z } from "zod";
import { CHARS_PER_TOKEN, MAX_OUTPUT_TOKENS_PER_SECOND, StreamUsage, worstCaseUsd } from "./meter";

/**
 * A call Spector stops itself (an early general answer the route didn't want) is charged what it used: its input,
 * and the output streamed so far. Never the worst case, and never a fallback hop that didn't happen (fix round 1,
 * 2026-12-08: each such abort booked about $0.80 against the cap).
 */

const ledgerFile = () => {
  const file = join(mkdtempSync(join(tmpdir(), "abort-")), "spend.json");
  writeFileSync(file, JSON.stringify({ version: 2, capUsd: 1000, calls: [], reservations: [], history: [] }));
  return file;
};
const charged = (file: string) => (JSON.parse(readFileSync(file, "utf8")) as { calls: Array<{ usd: number }> }).calls;

type Listener = (...a: unknown[]) => void;
/** A stream that sends `events` (stream events and text), then hangs until its signal is aborted. */
function hangingStream(events: Array<{ start?: { input: number; cacheRead?: number; cacheWrite?: number }; text?: string; thinking?: string }>) {
  return vi.fn((_params: unknown, o: { signal?: AbortSignal }) => {
    const on: Record<string, Listener[]> = {};
    const stream = {
      on(event: string, l: Listener) {
        (on[event] ??= []).push(l);
        return stream;
      },
      async finalMessage() {
        for (const e of events) {
          await Promise.resolve();
          if (e.start) {
            for (const l of on.streamEvent ?? [])
              l({ type: "message_start", message: { usage: { input_tokens: e.start.input, output_tokens: 1, cache_read_input_tokens: e.start.cacheRead ?? 0, cache_creation_input_tokens: e.start.cacheWrite ?? 0 } } });
          }
          if (e.text !== undefined) {
            for (const l of on.streamEvent ?? []) l({ type: "content_block_delta", delta: { type: "text_delta", text: e.text } });
            for (const l of on.text ?? []) l(e.text, "");
          }
          if (e.thinking !== undefined) for (const l of on.streamEvent ?? []) l({ type: "content_block_delta", delta: { type: "thinking_delta", thinking: e.thinking } });
        }
        await new Promise<never>((_, reject) => o.signal?.addEventListener("abort", () => reject(new Error("Request was aborted."))));
      },
    };
    return stream;
  });
}
const client = (stream: ReturnType<typeof hangingStream>) =>
  ({ beta: { messages: { parse: vi.fn(), stream } } }) as unknown as ConstructorParameters<typeof AnthropicModel>[0];

const request = (signal: AbortSignal) => ({
  binding: BRAIN_PROFILES.lyxe.composer,
  system: [{ name: "t", text: "You are a test.", cache: false }],
  user: "What does res judicata mean?",
  maxTokens: 16_000,
  signal,
  onText: () => undefined,
});

const sonnet = MODEL_PRICES.sonnet;

describe("a call Spector stops itself", () => {
  it("is charged its input and the output streamed so far, not the worst case with fallback hops", async () => {
    const file = ledgerFile();
    const stop = new AbortController();
    const text = "Res judicata bars a second suit on a claim already decided.";
    const model = new AnthropicModel(client(hangingStream([{ start: { input: 1200, cacheRead: 800 } }, { thinking: "Short." }, { text }])), new SpendLedger({ file, capUsd: 1000 }));
    const call = model.generateText(request(stop.signal));
    await new Promise((r) => setTimeout(r, 5));
    stop.abort();
    await expect(call).rejects.toThrow();
    const [row] = charged(file);
    const output = Math.ceil(("Short.".length + text.length) / CHARS_PER_TOKEN);
    const expected = (1200 * sonnet.inputPerMTok + 800 * sonnet.inputPerMTok * 0.1 + output * sonnet.outputPerMTok) / 1_000_000;
    // At least what was streamed (the time it ran may add a little: thinking that isn't streamed is billed too).
    expect(row!.usd).toBeGreaterThanOrEqual(expected - 1e-12);
    expect(row!.usd).toBeLessThan(0.01);
    const worst = worstCaseUsd(sonnet, { inputTokens: 1000, outputTokens: 16_000, cacheWrite: false, fallbackAttempts: 2 });
    expect(row!.usd).toBeLessThan(worst / 50);
  });

  it("stopped before the answer began, is charged its estimated input only", async () => {
    const file = ledgerFile();
    const stop = new AbortController();
    const model = new AnthropicModel(client(hangingStream([])), new SpendLedger({ file, capUsd: 1000 }));
    const call = model.generateText(request(stop.signal));
    await new Promise((r) => setTimeout(r, 5));
    stop.abort();
    await expect(call).rejects.toThrow();
    const [row] = charged(file);
    expect(row!.usd).toBeGreaterThan(0);
    expect(row!.usd).toBeLessThan(0.01);
  });
});

describe("StreamUsage", () => {
  it("never charges less than the time the answer ran allows, capped at max_tokens; unknown after a fallback", () => {
    let t = 0;
    const u = new StreamUsage(500, false, 1_000, () => t);
    expect(u.soFar()).toBeNull();
    u.streaming = true;
    expect(u.soFar()).toEqual([{ inputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }]);
    u.see({ type: "message_start", message: { usage: { input_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } });
    t = 1_000;
    expect(u.soFar()![0]!.outputTokens).toBe(MAX_OUTPUT_TOKENS_PER_SECOND);
    t = 60_000;
    expect(u.soFar()![0]!.outputTokens).toBe(1_000);
    u.see({ type: "content_block_start", content_block: { type: "fallback" } });
    expect(u.soFar()).toBeNull();
  });

  it("a non-streamed call keeps the worst case (nothing to read)", async () => {
    const file = ledgerFile();
    const stop = new AbortController();
    const parse = vi.fn((_p: unknown, o: { signal?: AbortSignal }) => new Promise((_, reject) => o.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
    const model = new AnthropicModel({ beta: { messages: { parse, stream: vi.fn() } } } as unknown as ConstructorParameters<typeof AnthropicModel>[0], new SpendLedger({ file, capUsd: 1000 }));
    const call = model.generate({ binding: BRAIN_PROFILES.lyxe.composer, system: [{ name: "t", text: "x", cache: false }], user: "q", schema: z.object({ a: z.string() }), maxTokens: 1000, signal: stop.signal });
    await new Promise((r) => setTimeout(r, 5));
    stop.abort();
    await expect(call).rejects.toThrow();
    expect(charged(file)[0]!.usd).toBeGreaterThan(0.01);
  });
});
