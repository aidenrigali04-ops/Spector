// @vitest-environment jsdom
import { textBody, type MessageRow } from "@spector/core/messages";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetMessages, namesKept } from "./kept";
import { createOutbox, type Answer, type Outbox } from "./outbox";

const START = Date.parse("2026-12-24T12:00:00.000Z");
/** Someone new in each test: the pages of the ones before are still open. */
let me: string;
let people = 0;
let written = 0;
const row = (text: string, channelId = "c1"): MessageRow => ({
  id: `pending-${text}`,
  channelId,
  authorId: "dana",
  authorKind: "member",
  kind: "message",
  body: textBody(text),
  bodyText: text,
  clientMsgId: text,
  createdAt: new Date(START + ++written).toISOString(),
  editedAt: null,
  deletedAt: null,
  pending: "sending",
});
const stored = (m: MessageRow): Answer => ({ stored: { ...m, id: `stored-${m.bodyText}`, pending: undefined } });
const nowhere: Answer = { wait: "unreachable" };

/** The server: what it was sent, in order, and what it answers (stored, unless told otherwise). */
let sent: string[];
let answers: Record<string, Answer[]>;
const sender = async (m: MessageRow) => {
  sent.push(m.bodyText);
  return answers[m.bodyText]?.shift() ?? stored(m);
};
/** A page with Messages open: each has its own outbox over the same browser storage. */
const open = (send: (m: MessageRow) => Promise<Answer> = sender) => {
  const box = createOutbox(me, send);
  box.start();
  return box;
};
const list = (box: Outbox) => box.state().unsent.map((u) => (u.error ? `${u.row.bodyText}: ${u.error}` : u.row.bodyText));
const kept = () => namesKept(me, "unsent/").length;
const online = (on: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(on);
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const settle = () => vi.advanceTimersByTimeAsync(0);
/** What another tab's change to storage does here: jsdom has only one window, so it's told by hand. */
const elsewhere = () => window.dispatchEvent(new StorageEvent("storage", { key: null }));

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  me = `dana-${++people}`;
  written = 0;
  sent = [];
  answers = {};
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("what's written", () => {
  it("goes out one at a time, in the order it was written, and leaves the list once it's stored", async () => {
    let answer!: (a: Answer) => void;
    const box = open((m) => {
      sent.push(m.bodyText);
      return new Promise((resolve) => (answer = resolve));
    });
    const told: [string, string[]][] = [];
    box.onStored((m) => told.push([m.id, list(box)]));
    const [a, b] = [row("a"), row("b")];
    const first = box.post(a);
    void box.post(b);
    await settle();
    expect(sent).toEqual(["a"]);
    expect(list(box)).toEqual(["a", "b"]);
    answer(stored(a));
    await settle();
    expect(await first).toMatchObject({ id: "stored-a" });
    // Told while it's still listed, so it's never off the screen.
    expect(told).toEqual([["stored-a", ["a", "b"]]]);
    expect(sent).toEqual(["a", "b"]);
    answer(stored(b));
    await settle();
    expect(list(box)).toEqual([]);
    expect(kept()).toBe(0);
  });

  it("waits without a connection, and goes by itself once there is one", async () => {
    const box = open();
    online(false);
    expect(box.state().stopped).toBe("offline");
    answers = { a: [nowhere, nowhere], b: [] };
    void box.post(row("a"));
    void box.post(row("b", "c2"));
    await settle();
    expect(list(box)).toEqual(["a", "b"]);
    // Nothing gets past the first: they go in order.
    expect(new Set(sent)).toEqual(new Set(["a"]));
    sent = [];
    answers = {};
    online(true);
    await settle();
    expect(sent).toEqual(["a", "b"]);
    expect(box.state()).toEqual({ unsent: [], stopped: null });
  });

  it("is tried again and again while Spector can't be reached, less and less often", async () => {
    answers = { a: Array(5).fill(nowhere) };
    const box = open();
    void box.post(row("a"));
    await settle();
    expect(box.state().stopped).toBe("unreachable");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toHaveLength(3);
    // Asked to, it doesn't wait.
    box.now();
    await settle();
    expect(sent).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(list(box)).toEqual([]);
    expect(box.state().stopped).toBeNull();
  });

  it("goes on past one the server refuses, which its author can send again or delete", async () => {
    answers = { a: [{ refused: "A message can't be empty." }], b: [{ refused: "No." }] };
    const box = open();
    const a = row("a");
    const first = box.post(a);
    void box.post(row("b"));
    void box.post(row("c"));
    await settle();
    expect(await first).toBeNull();
    expect(sent).toEqual(["a", "b", "c"]);
    expect(list(box)).toEqual(["a: A message can't be empty.", "b: No."]);
    expect(box.state().unsent[0]!.row.pending).toBe("failed");
    const again = box.post({ ...a, createdAt: row("later").createdAt });
    box.drop("b");
    await settle();
    expect(await again).toMatchObject({ id: "stored-a" });
    expect(list(box)).toEqual([]);
    expect(kept()).toBe(0);
  });

  it("isn't held up for good by one Spector breaks on", async () => {
    answers = { a: Array(6).fill({ wait: "failing" }) };
    const box = open();
    void box.post(row("a"));
    void box.post(row("b"));
    await vi.advanceTimersByTimeAsync(100_000);
    expect(sent).toEqual(["a", "a", "a", "a", "a", "a", "b"]);
    expect(list(box)).toEqual(["a: Spector couldn’t save it."]);
  });

  it("waits out an hour of Spector being away, and all of it goes then", async () => {
    let away = true;
    const box = open(async (m) => (away ? nowhere : sender(m)));
    void box.post(row("a"));
    void box.post(row("b"));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(list(box)).toEqual(["a", "b"]);
    away = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toEqual(["a", "b"]);
    expect(list(box)).toEqual([]);
  });
});

describe("what's kept", () => {
  it("outlives the page: what waited goes out, and what was refused still waits for its author", async () => {
    answers = { a: [{ refused: "No." }], b: [nowhere] };
    const before = open();
    void before.post(row("a"));
    void before.post(row("b"));
    await settle();
    sent = [];
    const after = open();
    expect(list(after)).toEqual(["a: No.", "b"]);
    await settle();
    expect(sent).toEqual(["b"]);
    expect(list(after)).toEqual(["a: No."]);
  });

  it("isn't sent by itself a day later", async () => {
    answers = { a: [nowhere] };
    void open().post(row("a"));
    await settle();
    vi.setSystemTime(START + 25 * 3_600_000);
    sent = [];
    const box = open();
    await settle();
    expect(sent).toEqual([]);
    expect(list(box)).toEqual(["a: It waited here for more than a day, so read it over first."]);
  });

  it("is gone once its author deletes it or signs out, and its late answer doesn't bring it back", async () => {
    let answer!: (a: Answer) => void;
    const box = open(() => new Promise((resolve) => (answer = resolve)));
    const a = box.post(row("a"));
    await settle();
    box.drop("a");
    expect(await a).toBeNull();
    expect(list(box)).toEqual([]);
    answer({ refused: "No." });
    await settle();
    void box.post(row("b"));
    await settle();
    forgetMessages();
    answer({ refused: "No." });
    await settle();
    expect(list(box)).toEqual([]);
    expect(kept()).toBe(0);
  });

  it("ignores what it can't read", async () => {
    localStorage.setItem(`spector-messages:${me}:unsent/x`, "{not json");
    localStorage.setItem(`spector-messages:${me}:unsent/y`, JSON.stringify({ row: { channelId: "c1" } }));
    localStorage.setItem("spector-messages:priya:unsent/z", JSON.stringify({ row: row("hers") }));
    const box = open();
    await settle();
    expect(list(box)).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("is sent where the browser keeps nothing, for as long as the page is open", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    answers = { a: [nowhere] };
    const box = open();
    void box.post(row("a"));
    await settle();
    expect(list(box)).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toEqual(["a", "a"]);
    expect(list(box)).toEqual([]);
  });
});

describe("two tabs", () => {
  it("show the same, and what one sent leaves the other", async () => {
    answers = { a: [nowhere, nowhere, nowhere] };
    const [one, two] = [open(), open()];
    await settle();
    const posted = one.post(row("a"));
    await settle();
    elsewhere();
    expect(list(two)).toEqual(["a"]);
    await settle();
    answers = {};
    two.now();
    await settle();
    expect(list(two)).toEqual([]);
    elsewhere();
    expect(await posted).toBeNull();
    expect(list(one)).toEqual([]);
  });

  it("send in turn, each message once and in order", async () => {
    let last: Promise<unknown> = Promise.resolve();
    vi.stubGlobal("navigator", Object.create(navigator, { onLine: { value: true }, locks: { value: { request: (_: string, work: () => Promise<void>) => (last = last.then(work)) } } }));
    const slow = async (m: MessageRow) => {
      await new Promise((r) => setTimeout(r, 100));
      return sender(m);
    };
    const [one, two] = [open(slow), open(slow)];
    void one.post(row("a"));
    void two.post(row("b"));
    void one.post(row("c"));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sent).toEqual(["a", "b", "c"]);
  });
});

describe("a send", () => {
  const answering = (status: number, body: unknown) => {
    const fetching = vi.fn<(address: string, init: RequestInit) => Promise<Response>>(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetching);
    return fetching;
  };
  const posting = async (m = row("a")) => {
    const box = createOutbox(me);
    box.start();
    void box.post(m);
    await vi.advanceTimersByTimeAsync(0);
    return box;
  };

  it("says who wrote it, what and where", async () => {
    const a = row("a");
    const fetching = answering(200, { ok: true, data: { ...a, id: "stored-a" } });
    const box = await posting({ ...a, typed: { text: "*a*", mentions: [] }, files: [{ id: "f1", name: "x.pdf", mime: "application/pdf", size: 1, width: null, height: null }], threadParentId: "t1", alsoInChannel: true });
    expect(list(box)).toEqual([]);
    const [address, init] = fetching.mock.calls[0]!;
    expect([address, init.method, init.keepalive]).toEqual(["/api/messages/post", "POST", true]);
    expect(JSON.parse(init.body as string)).toEqual({ from: me, channel: "c1", typed: { text: "*a*", mentions: [] }, clientMsgId: "a", files: ["f1"], reply: { to: "t1", alsoInChannel: true } });
  });

  it.each([
    ["refused", 200, { ok: false, error: "That conversation isn't open to you." }, ["a: That conversation isn't open to you."], null],
    ["signed out", 401, { ok: false, error: "Sign in again to send it." }, ["a"], "signed-out"],
    ["the server is down", 503, { ok: false, error: "Try again." }, ["a"], "unreachable"],
    ["nothing gets to the server", 502, "<html>Bad gateway</html>", ["a"], "unreachable"],
    ["not Spector's answer", 200, "<html>Pay for Wi-Fi</html>", ["a"], "unreachable"],
    ["not Spector's answer, and JSON", 200, {}, ["a"], "unreachable"],
    ["nothing at all", 200, null, ["a"], "unreachable"],
    ["stored, it says, and not what", 200, { ok: true }, ["a"], "unreachable"],
  ])("%s", async (_, status, body, left, stopped) => {
    answering(status, body);
    const box = await posting();
    expect(list(box)).toEqual(left);
    expect(box.state().stopped).toBe(stopped);
  });

  it("that breaks each time is given up on, and one Spector is away for isn't", async () => {
    const fetching = answering(500, { ok: false, error: "That didn't go through. Try again." });
    const broken = await posting();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(fetching).toHaveBeenCalledTimes(6);
    expect(list(broken)).toEqual(["a: Spector couldn’t save it."]);
    me = `dana-${++people}`;
    answering(503, { ok: false, error: "Try again." });
    const away = await posting();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(list(away)).toEqual(["a"]);
  });
});
