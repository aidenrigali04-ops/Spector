import { describe, expect, it, vi } from "vitest";
import { chatLine, chatOn, ndjsonResponse, parseTurnRequest, TOO_LARGE_COPY } from "./chat-server";
import { navFeatures } from "./checks-server";

const json = (body: unknown) =>
  new Request("http://localhost/api/chats/x/messages", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const noExtract = async () => {
  throw new Error("not used");
};

describe("chatOn", () => {
  it("is on with the recorded replies and the local firm database (development)", () => {
    expect(chatOn({ NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" })).toBe(true);
  });

  it("is off without the recorded replies", () => {
    expect(chatOn({ NODE_ENV: "development" })).toBe(false);
  });

  it("refuses live answers in this slice: SPECTOR_CHAT_LIVE alone keeps chat off", () => {
    expect(chatOn({ NODE_ENV: "development", SPECTOR_CHAT_LIVE: "true" })).toBe(false);
  });

  it("is what the sidebar is told (navFeatures.chatOn)", () => {
    for (const env of [
      { NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "true" },
      { NODE_ENV: "development", SPECTOR_FIXTURE_MODE: "TRUE " },
      { NODE_ENV: "development" },
      { NODE_ENV: "development", SPECTOR_CHAT_LIVE: "true" },
      { NODE_ENV: "development", VERCEL: "1", SPECTOR_FIXTURE_MODE: "true" },
      { NODE_ENV: "production" },
    ]) {
      expect(navFeatures(env).chatOn, JSON.stringify(env)).toBe(chatOn(env));
    }
  });

  it("is off wherever the local firm database is off (production, Vercel)", () => {
    expect(chatOn({ NODE_ENV: "production", SPECTOR_FIXTURE_MODE: "true" })).toBe(false);
    expect(chatOn({ NODE_ENV: "development", VERCEL: "1", SPECTOR_FIXTURE_MODE: "true" })).toBe(false);
  });
});

describe("parseTurnRequest", () => {
  it("reads a question, its mode and an optional document", async () => {
    const parsed = await parseTurnRequest(json({ text: " When does the lease end? ", mode: "thorough", document: { name: "lease.txt", text: "The term ends." } }), noExtract);
    expect(parsed).toEqual({
      ok: true,
      turn: { text: "When does the lease end?", mode: "thorough", slash: null, document: { name: "lease.txt", text: "The term ends." }, retry: false },
    });
  });

  it("refuses an empty question, an unknown mode or slash, and extra fields", async () => {
    for (const body of [
      { text: "  ", mode: "quick" },
      { text: "Hi", mode: "deep" },
      { text: "Hi", mode: "quick", slash: "delete-all" },
      { text: "Hi", mode: "quick", model: "x" },
      { text: "Hi", mode: "quick", document: { name: "", text: "x" } },
    ]) {
      const parsed = await parseTurnRequest(json(body), noExtract);
      expect(parsed.ok, JSON.stringify(body)).toBe(false);
      if (!parsed.ok) expect(parsed.status).toBe(400);
    }
  });

  it("refuses a document over 4 MB with the checks' wording", async () => {
    const parsed = await parseTurnRequest(json({ text: "Hi", mode: "quick", document: { name: "big.txt", text: "a".repeat(4 * 1024 * 1024 + 1) } }), noExtract);
    expect(parsed).toEqual({ ok: false, status: 413, message: TOO_LARGE_COPY });
  });

  it("reads a file upload through the extractor", async () => {
    const form = new FormData();
    form.set("text", "What does it say?");
    form.set("mode", "quick");
    form.set("file", new File(["%PDF"], "brief.pdf"));
    const parsed = await parseTurnRequest(new Request("http://localhost/x", { method: "POST", body: form }), async (_f, name) => ({ text: `text of ${name}` }));
    expect(parsed).toEqual({ ok: true, turn: { text: "What does it say?", mode: "quick", slash: null, document: { name: "brief.pdf", text: "text of brief.pdf" }, retry: false } });
  });
});

describe("chatLine", () => {
  it("is one JSON line per event", () => {
    expect(chatLine({ type: "final", messageId: "m1" })).toBe('{"type":"final","messageId":"m1"}\n');
  });

  it("sends only the event's own fields", () => {
    const leaked = { type: "routed", intent: "app_question", model: "secret-model-id" } as never;
    expect(chatLine(leaked)).toBe('{"type":"routed","intent":"app_question"}\n');
  });
});

describe("ndjsonResponse", () => {
  it("a request already aborted when the body is made closes at once: the turn is stopped and onClose runs", async () => {
    const left = new AbortController();
    left.abort();
    let ran = false;
    async function* turn() {
      ran = true;
      yield { type: "final", messageId: "m" } as const;
    }
    const onClose = vi.fn();
    ndjsonResponse(turn(), left.signal, onClose);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ran).toBe(false);
  });
});
