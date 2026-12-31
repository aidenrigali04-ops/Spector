// @vitest-environment jsdom
import { act, Activity, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { STREAM_ERROR_COPY } from "./chat-stream-client";
import { newTurn, turnsFromMessages, type StoredMessage, type Turn } from "./chat-turns";
import { handOff, postTurn, removeChatDocument, STOPPED_COPY, takeHandOff, useChat, type UseChat } from "./use-chat";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const ANSWER = { bottomLine: "Yes.", why: [], missing: [], nextStep: "", notInRecord: false };
const line = (e: unknown) => JSON.stringify(e) + "\n";

/** A stream the test feeds line by line; closed by `end`. */
function feed() {
  const enc = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) });
  return {
    response: new Response(body, { headers: { "content-type": "application/x-ndjson" } }),
    push: (e: unknown) => controller.enqueue(enc.encode(line(e))),
    end: () => controller.close(),
    error: (e: unknown) => controller.error(e),
  };
}

let root: Root | undefined;
let chat: UseChat;
const seen = (c: UseChat) => {
  chat = c;
};
function Harness({ turns = [] }: { turns?: Turn[] }) {
  const c = useChat("chat-1", turns);
  useEffect(() => seen(c));
  return null;
}
function mount() {
  const host = document.createElement("div");
  root = createRoot(host);
  act(() => root!.render(<Harness />));
}
/** The page refreshed, with the turns stored by then: a question with no answer yet, or [question, its answer]. */
const refresh = (...stored: (string | [string, string])[]) => {
  const turns = turnsFromMessages(
    stored.flatMap((s, i): StoredMessage[] => {
      const [text, bottomLine] = typeof s === "string" ? [s] : s;
      const question: StoredMessage = { id: `q${i}`, role: "user", content: { text, slash: null, mode: "quick", document: null } };
      return bottomLine ? [question, { id: `a${i}`, role: "assistant", content: { kind: "answer", answer: { ...ANSWER, bottomLine }, sources: [], final: true } }] : [question];
    }),
  );
  act(() => root!.render(<Harness turns={turns} />));
};
/** Each question on screen, with its answer. */
const said = () => chat.turns.map((t) => [t.question, t.reply.kind === "answer" ? (t.reply.answer as { bottomLine: string }).bottomLine : (t.error ?? null)]);
const ask = (text: string) => act(async () => void (await chat.send({ text, mode: "quick", document: null, matterId: null })));
const flush = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  vi.unstubAllGlobals();
});

describe("useChat", () => {
  it("adds the question at once, then fills its reply event by event", async () => {
    const stream = feed();
    vi.stubGlobal("fetch", vi.fn(async () => stream.response));
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    expect(chat.turns).toHaveLength(1);
    expect(chat.turns[0]).toMatchObject({ question: "Q?", reply: { kind: "none" } });
    expect(chat.busy).toBe(true);
    stream.push({ type: "routed", intent: "case_law_question" });
    stream.push({ type: "answer", messageId: "m1", answer: ANSWER });
    await flush();
    expect(chat.turns[0]!.reply).toMatchObject({ kind: "answer", final: false });
    stream.push({ type: "final", messageId: "m1" });
    stream.end();
    await flush();
    expect(chat.turns[0]!.reply).toMatchObject({ kind: "answer", final: true });
    expect(chat.busy).toBe(false);
  });

  it("goes on with what was asked elsewhere, once nothing is being answered here", async () => {
    const stream = feed();
    vi.stubGlobal("fetch", vi.fn(async () => stream.response));
    mount();
    await ask("First?");
    // Read while the first is being written: older than what's on screen by the time it's done.
    refresh("First?", ["On its own page?", "Two."]);
    stream.push({ type: "answer", messageId: "m1", answer: ANSWER });
    stream.push({ type: "final", messageId: "m1" });
    stream.end();
    await flush();
    expect(said()).toEqual([["First?", "Yes."]]);
    refresh(["First?", "Yes."]);
    expect(chat.turns[0]!.id).toMatch(/^turn-/);
    refresh(["First?", "Yes."], ["On its own page?", "Two."]);
    expect(said()).toEqual([["First?", "Yes."], ["On its own page?", "Two."]]);
  });

  it("shows an answer finished elsewhere to a question it has without one", () => {
    root = createRoot(document.createElement("div"));
    refresh("On its own page?");
    expect(said()).toEqual([["On its own page?", null]]);
    refresh(["On its own page?", "Two."]);
    expect(said()).toEqual([["On its own page?", "Two."]]);
  });

  it("keeps the answer to a question asked again, when the page refreshes as it's written", async () => {
    const stream = feed();
    vi.stubGlobal("fetch", vi.fn(async () => stream.response));
    root = createRoot(document.createElement("div"));
    refresh("First?", ["Second?", "Two."]);
    act(() => chat.retry(chat.turns[0]!.id));
    // The server stores a question asked again after a later one a second time.
    refresh("First?", ["Second?", "Two."], "First?");
    stream.push({ type: "answer", messageId: "m1", answer: ANSWER });
    stream.push({ type: "final", messageId: "m1" });
    stream.end();
    await flush();
    expect(said()).toEqual([["First?", "Yes."], ["Second?", "Two."]]);
  });

  it("says an answer stopped when the page was left as it was written, and Back shows it again", async () => {
    const stream = feed();
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      init.signal?.addEventListener("abort", () => stream.error(new DOMException("Aborted", "AbortError")));
      return stream.response;
    }));
    const page = (mode: "visible" | "hidden") => act(async () => root!.render(<Activity mode={mode}><Harness /></Activity>));
    root = createRoot(document.createElement("div"));
    await page("visible");
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    await page("hidden");
    await flush();
    await page("visible");
    expect(chat.busy).toBe(false);
    expect(chat.turns[0]!.error).toBe(STOPPED_COPY);
  });

  it("stops reading when the page goes away (navigation aborts the request)", async () => {
    const stream = feed();
    let signal: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return stream.response;
      }),
    );
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    await flush();
    expect(signal?.aborted).toBe(false);
    act(() => root!.unmount());
    root = undefined;
    expect(signal?.aborted).toBe(true);
  });

  it("a failed stream keeps what arrived, says so, and Retry asks again", async () => {
    const first = feed();
    const second = feed();
    const fetchMock = vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response);
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    first.push({ type: "answer", messageId: "m1", answer: ANSWER });
    first.end();
    await flush();
    expect(chat.turns[0]).toMatchObject({ reply: { kind: "answer" }, error: STREAM_ERROR_COPY });
    await act(async () => chat.retry(chat.turns[0]!.id));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(chat.turns).toHaveLength(1);
    expect(chat.turns[0]).toMatchObject({ question: "Q?", error: null, reply: { kind: "none" } });
  });

  it("one turn at a time", async () => {
    const stream = feed();
    vi.stubGlobal("fetch", vi.fn(async () => stream.response));
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    let second = true;
    await act(async () => void (second = await chat.send({ text: "Again?", mode: "quick", document: null, matterId: null })));
    expect(second).toBe(false);
    expect(chat.turns).toHaveLength(1);
  });
});

describe("useChat, fix round 1", () => {
  it("a send after a stopped turn is not refused, and the stopped turn shows the notice", async () => {
    const first = feed();
    const second = feed();
    const fetchMock = vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response);
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    // Something outside the hook stopped the request (a dropped connection reads the same way).
    await act(async () => {
      first.error(new DOMException("aborted", "AbortError"));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(init.signal).toBeDefined();
    expect(chat.turns[0]!.error).toBe(STREAM_ERROR_COPY);
    expect(chat.busy).toBe(false);
    let ok = false;
    await act(async () => void (ok = await chat.send({ text: "Again?", mode: "quick", document: null, matterId: null })));
    expect(ok).toBe(true);
  });

  it("Retry tells the server it is the same question, so it is stored once", async () => {
    const first = feed();
    const second = feed();
    const fetchMock = vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response);
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: null })));
    first.end();
    await flush();
    await act(async () => chat.retry(chat.turns[0]!.id));
    const body = (n: number) => JSON.parse((fetchMock.mock.calls[n]![1] as RequestInit).body as string);
    expect(body(0).retry).toBeUndefined();
    expect(body(1).retry).toBe(true);
  });

  it("Retry takes the document as it reads now, when it's given one", async () => {
    const first = feed();
    const second = feed();
    const fetchMock = vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response);
    vi.stubGlobal("fetch", fetchMock);
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: { name: "Letter", text: "Before." }, matterId: null })));
    first.end();
    await flush();
    await act(async () => chat.retry(chat.turns[0]!.id, { name: "Letter", text: "After." }));
    expect(JSON.parse((fetchMock.mock.calls[1]![1] as RequestInit).body as string)).toMatchObject({ text: "Q?", retry: true, document: { name: "Letter", text: "After." } });
  });

  void STOPPED_COPY;
});

describe("postTurn", () => {
  it("sends text as JSON and a file as a form upload", async () => {
    const fetchMock = vi.fn(async () => new Response(""));
    await postTurn("c1", { text: "Q?", mode: "thorough", document: { name: "brief.pdf", text: "The brief." }, matterId: null }, undefined, fetchMock);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/chats/c1/messages");
    expect(JSON.parse(init.body as string)).toEqual({ text: "Q?", mode: "thorough", document: { name: "brief.pdf", text: "The brief." } });
    const f = new File(["x"], "brief.pdf");
    await postTurn("c1", { text: "Q?", mode: "quick", document: { name: "brief.pdf", file: f }, matterId: null }, undefined, fetchMock);
    const form = (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as FormData;
    expect(form.get("text")).toBe("Q?");
    expect(form.get("file")).toBeInstanceOf(File);
  });

  it("a kept document is sent as a flag, with no name or text", async () => {
    const fetchMock = vi.fn(async () => new Response(""));
    await postTurn("c1", { text: "Q?", mode: "quick", document: { name: "lease.pdf", kept: true }, matterId: null }, undefined, fetchMock);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ text: "Q?", mode: "quick", keepDocument: true });
  });

  it("sends what the question is for (Research, Strategy) with text and with a file", async () => {
    const fetchMock = vi.fn(async () => new Response(""));
    const focus = { kind: "strategy", side: "defendant", stage: null } as const;
    await postTurn("c1", { text: "Q?", mode: "thorough", document: null, matterId: null, focus }, undefined, fetchMock);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ text: "Q?", mode: "thorough", focus });
    const file = new File(["x"], "brief.pdf");
    await postTurn("c1", { text: "Q?", mode: "thorough", document: { name: "brief.pdf", file }, matterId: null, focus }, undefined, fetchMock);
    const form = (fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as FormData;
    expect(JSON.parse(form.get("focus") as string)).toEqual(focus);
  });
});

describe("postTurn with names in the question", () => {
  const chips = [{ kind: "document" as const, id: "5eed0000-0000-4000-8000-0000000d0c03", label: "Lease amendment", date: null, time: null, part: null, at: 21 }];
  const reads = [{ id: "5eed0000-0000-4000-8000-0000000d0c03", name: "Lease amendment", part: null }];

  it("sends them, and what it reads, with text and with a file; a message says it's one", async () => {
    const fetchMock = vi.fn(async () => new Response(""));
    const ask = { text: "What is the rent in Lease amendment?", mode: "quick" as const, matterId: null, chips, reads };
    await postTurn("c1", { ...ask, document: null }, undefined, fetchMock);
    const bodyOf = (call: number) => (fetchMock.mock.calls[call] as unknown as [string, RequestInit])[1].body;
    expect(JSON.parse(bodyOf(0) as string)).toEqual({ text: ask.text, mode: "quick", chips, reads });
    await postTurn("c1", { ...ask, document: { name: "brief.pdf", file: new File(["x"], "brief.pdf") } }, undefined, fetchMock);
    const form = bodyOf(1) as FormData;
    expect(JSON.parse(form.get("chips") as string)).toEqual(chips);
    expect(JSON.parse(form.get("reads") as string)).toEqual(reads);
    expect(form.has("writes")).toBe(false);
    await postTurn("c1", { text: "Email Sam", mode: "quick", document: null, matterId: null, writes: true }, undefined, fetchMock);
    expect(JSON.parse(bodyOf(2) as string)).toEqual({ text: "Email Sam", mode: "quick", writes: true });
  });
});

describe("a question from before a reload", () => {
  it("is asked again with the names in it and the documents it read", async () => {
    const chips = [{ kind: "document", id: "5eed0000-0000-4000-8000-0000000d0c03", label: "Lease amendment", date: null, time: null, part: null, at: 11 }] as const;
    const reads = [{ id: "5eed0000-0000-4000-8000-0000000d0c03", name: "Lease amendment", part: null }];
    const failed: Turn = { ...newTurn("u1", { text: "Summarise Lease amendment", mode: "quick", document: null, chips, reads }), error: "It didn't finish." };
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string));
      return new Response(new ReadableStream());
    }));
    root = createRoot(document.createElement("div"));
    act(() => root!.render(<Harness turns={[failed]} />));
    await act(async () => void chat.retry("u1"));
    expect(sent).toEqual([{ text: "Summarise Lease amendment", mode: "quick", retry: true, chips, reads }]);
  });

  it("is asked again as Research when it was sent as Research, from a stored question", async () => {
    const focus = { kind: "research", jurisdiction: null } as const;
    const [stored] = turnsFromMessages([{ id: "u1", role: "user", content: { text: "Research whether a lease ends", slash: null, mode: "thorough", document: null, focus } }]);
    expect(turnsFromMessages([{ id: "u2", role: "user", content: { text: "Q?", slash: null, mode: "quick", document: null, focus: { kind: "other" } } }])[0]!.focus).toBeUndefined();
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string));
      return new Response(new ReadableStream());
    }));
    root = createRoot(document.createElement("div"));
    act(() => root!.render(<Harness turns={[{ ...stored!, error: "It didn't finish." }]} />));
    await act(async () => void chat.retry("u1"));
    expect(sent).toEqual([{ text: "Research whether a lease ends", mode: "thorough", retry: true, focus }]);
  });
});

describe("removeChatDocument", () => {
  it("asks the server to clear the chat's document", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await removeChatDocument("c 1", fetchMock)).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c%201/document", { method: "DELETE" });
    expect(await removeChatDocument("c1", async () => Promise.reject(new Error("offline")))).toBe(false);
  });
});

describe("hand-off between pages", () => {
  it("is taken once", () => {
    handOff("c9", { document: { name: "brief.pdf", text: "x" } });
    expect(takeHandOff("c9")).toEqual({ document: { name: "brief.pdf", text: "x" } });
    expect(takeHandOff("c9")).toBeNull();
  });
});

describe("useChat, fact proposals (C5 screens)", () => {
  const PROPOSAL = { kind: "jurisdiction", label: "Court", value: "S.D.N.Y.", quote: "in the Southern District of New York" };

  it("is no longer busy at final, while the stream stays open for the facts; they still arrive", async () => {
    const first = feed();
    const second = feed();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(first.response).mockResolvedValueOnce(second.response));
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: "m-1" })));
    first.push({ type: "answer", messageId: "m1", answer: ANSWER });
    first.push({ type: "final", messageId: "m1" });
    await flush();
    expect(chat.busy).toBe(false);
    first.push({ type: "facts", proposals: [PROPOSAL] });
    await flush();
    expect(chat.turns[0]!.factProposals).toEqual([PROPOSAL]);
    expect(chat.turns[0]!.error ?? null).toBeNull();
    let ok = false;
    await act(async () => void (ok = await chat.send({ text: "Again?", mode: "quick", document: null, matterId: "m-1" })));
    expect(ok).toBe(true);
    expect(chat.busy).toBe(true);
  });

  it("a garbled line after final leaves the answer alone", async () => {
    const first = feed();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(first.response));
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: "m-1" })));
    first.push({ type: "answer", messageId: "m1", answer: ANSWER });
    first.push({ type: "final", messageId: "m1" });
    await flush();
    await act(async () => {
      first.push("{not json");
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(chat.turns[0]!.error ?? null).toBeNull();
  });

  it("a stream that fails after final leaves the finished answer alone: no error, no Try again", async () => {
    const first = feed();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(first.response));
    mount();
    await act(async () => void (await chat.send({ text: "Q?", mode: "quick", document: null, matterId: "m-1" })));
    first.push({ type: "answer", messageId: "m1", answer: ANSWER });
    first.push({ type: "final", messageId: "m1" });
    await flush();
    // A cut-off line, the server's own error, then the connection drops: all after the answer was complete.
    first.push({ type: "error", message: "The suggestions couldn't be made." });
    await flush();
    expect(chat.turns[0]!.error ?? null).toBeNull();
    await act(async () => {
      first.error(new TypeError("network down"));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(chat.turns[0]!.error ?? null).toBeNull();
    expect(chat.turns[0]!.reply).toMatchObject({ kind: "answer", final: true });
    expect(chat.busy).toBe(false);
  });
});
