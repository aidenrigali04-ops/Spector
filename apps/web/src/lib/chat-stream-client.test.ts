import type { ChatEvent } from "@spector/core";
import { describe, expect, it } from "vitest";
import { readChatStream, STREAM_ERROR_COPY } from "./chat-stream-client";

const ANSWER = { bottomLine: "Yes.", why: [], missing: [], nextStep: "Read it.", notInRecord: false };

/** A response whose body arrives in the given chunks. */
function responseOf(chunks: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const chunk of chunks) c.enqueue(enc.encode(chunk));
      c.close();
    },
  });
  return new Response(body, { headers: { "content-type": "application/x-ndjson" } });
}

async function read(chunks: string[]): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  await readChatStream(responseOf(chunks), (e) => events.push(e));
  return events;
}

describe("readChatStream", () => {
  it("reads one event per line, in order, across chunk boundaries", async () => {
    const lines = [
      { type: "routed", intent: "case_law_question" },
      { type: "answer", messageId: "m1", answer: ANSWER },
      { type: "final", messageId: "m1" },
    ].map((e) => JSON.stringify(e));
    const all = lines.join("\n") + "\n";
    const events = await read([all.slice(0, 17), all.slice(17, 60), all.slice(60)]);
    expect(events.map((e) => e.type)).toEqual(["routed", "answer", "final"]);
  });

  it("reads what a text is about to be written from", async () => {
    const [plain, written, wrong] = await Promise.all(
      [{}, { writtenFrom: ["Lease amendment"] }, { writtenFrom: "Lease amendment" }].map((more) => read([JSON.stringify({ type: "routed", intent: "general", ...more }) + "\n"])),
    );
    expect(plain![0]).toEqual({ type: "routed", intent: "general" });
    expect(written![0]).toEqual({ type: "routed", intent: "general", writtenFrom: ["Lease amendment"] });
    expect(wrong![0]!.type).toBe("error");
  });

  it("reads a source with a case citation, a mention and the text-unchecked note", async () => {
    const citation = { id: "c0", rawText: "309 U.S. 331", checks: {}, badge: "unverified" };
    const events = await read([
      JSON.stringify({ type: "source", item: "why", index: 0, citation, quote: null }) + "\n",
      JSON.stringify({ type: "mention", field: "bottomLine", index: null, text: "309 U.S. 331", citation }) + "\n",
      JSON.stringify({ type: "text_unchecked" }) + "\n",
      JSON.stringify({ type: "final", messageId: "m1" }) + "\n",
    ]);
    expect(events.map((e) => e.type)).toEqual(["source", "mention", "text_unchecked", "final"]);
  });

  it("keeps a record quote's support review on its source event", async () => {
    const support = { kind: "proposition_support", outcome: "warn", performedBy: "auditor_model", reason: "Partly supported." };
    const [event] = await read([JSON.stringify({ type: "source", item: "why", index: 0, citation: null, quote: null, support }) + "\n"]);
    expect(event).toMatchObject({ type: "source", support });
  });

  it("ends with the error copy on a line that fails the schema, and reads nothing after it", async () => {
    const events = await read([
      JSON.stringify({ type: "routed", intent: "document_question" }) + "\n",
      '{"type":"answer","answer":{"model":"x"}}\n',
      JSON.stringify({ type: "final", messageId: "m1" }) + "\n",
    ]);
    expect(events).toEqual([
      { type: "routed", intent: "document_question" },
      { type: "error", message: STREAM_ERROR_COPY },
    ]);
    expect(STREAM_ERROR_COPY).toBe("Spector hit a problem generating this answer. Please try again.");
  });

  it("ends with the error copy on a line that isn't JSON", async () => {
    expect(await read(["not json\n"])).toEqual([{ type: "error", message: STREAM_ERROR_COPY }]);
  });

  it("ends with the error copy when the stream stops before final or error", async () => {
    const events = await read([JSON.stringify({ type: "routed", intent: "document_question" }) + "\n"]);
    expect(events.at(-1)).toEqual({ type: "error", message: STREAM_ERROR_COPY });
  });

  it("ends with the error copy when the answer isn't a stream (an error status)", async () => {
    const res = Response.json({ error: "This chat wasn't found." }, { status: 404 });
    const events: ChatEvent[] = [];
    await readChatStream(res, (e) => events.push(e));
    expect(events).toEqual([{ type: "error", message: "This chat wasn't found." }]);
  });

  it("start_check ends a turn without an error", async () => {
    expect(await read([JSON.stringify({ type: "start_check" }) + "\n"])).toEqual([{ type: "start_check" }]);
  });

  it("reads the fact proposals and next prompts sent after final, in either order, and nothing else after them", async () => {
    const proposals = [{ kind: "key_date", label: "Lease ends", value: "31 March 2027", quote: "The term of this lease ends on 31 March 2027." }];
    const lines = [
      { type: "answer", messageId: "m1", answer: ANSWER },
      { type: "final", messageId: "m1" },
      { type: "facts", proposals },
      { type: "suggestions", suggestions: ["Draft the notice"] },
      { type: "routed", intent: "case_law_question" },
      { type: "suggestions", suggestions: ["Never read"] },
    ].map((e) => JSON.stringify(e) + "\n");
    expect(await read(lines)).toEqual([
      { type: "answer", messageId: "m1", answer: ANSWER },
      { type: "final", messageId: "m1" },
      { type: "facts", proposals },
      { type: "suggestions", suggestions: ["Draft the notice"] },
    ]);
  });

  it("a stream that closes after final ends quietly, and a bad proposal is refused", async () => {
    expect((await read([JSON.stringify({ type: "final", messageId: "m1" }) + "\n"])).map((e) => e.type)).toEqual(["final"]);
    const bad = { type: "facts", proposals: [{ kind: "rumour", label: "x", value: "y", quote: "z" }] };
    expect(await read([JSON.stringify(bad) + "\n"])).toEqual([{ type: "error", message: STREAM_ERROR_COPY }]);
  });
});
