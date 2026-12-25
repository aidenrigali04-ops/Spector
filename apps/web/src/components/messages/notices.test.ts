// @vitest-environment jsdom
import type { Notice, Notices } from "@/server/messages/notices";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Who's told of what, outside the page: one tab asks the server, nothing is told of twice, and nothing that's in front
 * of its reader is. The server decides what's worth telling of; here it says what it's asked to.
 */

const ME = "11111111-1111-4111-8111-111111111111";
const ROOM = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

/** The browser's tabs, in one: what one posts, the others hear. */
class Tabs {
  static all = new Set<Tabs>();
  private hear: ((e: MessageEvent) => void)[] = [];
  constructor(readonly name: string) {
    Tabs.all.add(this);
  }
  addEventListener(_: string, fn: (e: MessageEvent) => void) {
    this.hear.push(fn);
  }
  postMessage(data: unknown) {
    for (const t of Tabs.all) if (t !== this && t.name === this.name) t.hear.forEach((fn) => fn({ data } as MessageEvent));
  }
  close() {
    Tabs.all.delete(this);
  }
}

interface Shown {
  title: string;
  body?: string;
  tag?: string;
  onclick?: () => void;
  close: () => void;
}
let shown: Shown[] = [];
class FakeNotification implements Shown {
  static permission: NotificationPermission = "granted";
  body?: string;
  tag?: string;
  onclick?: () => void;
  constructor(
    readonly title: string,
    { body, tag }: NotificationOptions = {},
  ) {
    this.body = body;
    this.tag = tag;
    shown.push(this);
  }
  close() {}
}

/** One holder at a time, and the next when it lets go. */
function locks() {
  const queue: (() => void)[] = [];
  let held = false;
  return {
    request: async (_: string, { signal }: { signal: AbortSignal }, run: () => Promise<void>) => {
      if (held) await new Promise<void>((next, no) => (queue.push(next), signal.addEventListener("abort", () => no(new Error("aborted")))));
      held = true;
      await run().finally(() => {
        held = false;
        queue.shift()?.();
      });
    },
  };
}

let clock = 0;
let next: Partial<Notices>[] = [];
let asked: (string | null)[] = [];
let status = 200;
const fetched = vi.fn(async (url: string) => {
  asked.push(new URL(url, "http://x").searchParams.get("since"));
  if (status !== 200) return new Response("{}", { status });
  return Response.json({ now: `2026-12-25T10:00:0${clock++}.000Z`, waiting: 0, notices: [], ...next.shift() });
});
const said = (key: string, more: Partial<Notice> = {}): Notice => ({ key, messageId: key, channelId: ROOM, reminder: false, title: `from ${key}`, body: "hello", ...more });

let stops: (() => void)[] = [];
const go = vi.fn();
let focused = false;
/** The module as a browser tab has it, watching. */
async function tab() {
  vi.resetModules();
  const [notices, waiting] = await Promise.all([import("./notices"), import("./waiting")]);
  const stop = notices.watchNotices(ME, go);
  stops.push(stop);
  await vi.advanceTimersByTimeAsync(0);
  return { ...notices, waiting, stop };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Until the next time it asks, and then for the other windows to say what's in front in them. */
const ROUND = 20_000 + 150;
const withLocks = (value: unknown) => Object.defineProperty(navigator, "locks", { value, configurable: true });

beforeEach(() => {
  vi.useFakeTimers();
  [clock, next, asked, status, shown, stops, focused] = [0, [], [], 200, [], [], false];
  go.mockClear();
  fetched.mockClear();
  Tabs.all.clear();
  FakeNotification.permission = "granted";
  localStorage.clear();
  history.replaceState(null, "", "/clients");
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("BroadcastChannel", Tabs);
  vi.stubGlobal("Notification", FakeNotification);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(window, "focus").mockImplementation(() => undefined);
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(() => {
  stops.forEach((stop) => stop());
  Reflect.deleteProperty(navigator, "locks");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("being told of new messages", () => {
  it("starts from now, and then tells of what came since, once; a click opens it", async () => {
    next = [{ waiting: 2 }, { waiting: 3, notices: [said("a")] }, { waiting: 3, notices: [said("a"), said("b")] }];
    await tab();
    expect(asked).toEqual([null]);
    expect(shown).toHaveLength(0);
    await pass(ROUND);
    expect(asked[1]).toBe("2026-12-25T10:00:00.000Z");
    expect(shown.map((n) => [n.title, n.body])).toEqual([["from a", "hello"]]);
    await pass(ROUND);
    expect(shown.map((n) => n.title)).toEqual(["from a", "from b"]);
    shown[1]!.onclick!();
    expect(go).toHaveBeenCalledWith(`/messages/${ROOM}?m=b`);
  });

  it("says nothing of the conversation in front of its reader, but reminds them there too", async () => {
    focused = true;
    history.replaceState(null, "", `/messages/${ROOM}`);
    next = [{}, { notices: [said("a"), said("b", { channelId: OTHER }), said("c", { reminder: true, title: "Reminder" })] }];
    await tab();
    await pass(20_000);
    expect(shown.map((n) => n.title)).toEqual(["from b", "Reminder"]);
  });

  it("nor of one that's in front in another window", async () => {
    next = [{}, { notices: [said("a"), said("b", { channelId: OTHER })] }];
    await tab();
    const window2 = new Tabs("spector-messages");
    window2.addEventListener("message", ({ data }) => "whoIsInFront" in data && window2.postMessage({ inFront: ROOM, asked: data.whoIsInFront }));
    await pass(ROUND);
    expect(shown.map((n) => n.title)).toEqual(["from b"]);
  });

  it("without the browser's yes it only counts, and asks less often", async () => {
    FakeNotification.permission = "default";
    next = [{ waiting: 1 }, { waiting: 2, notices: [said("a")] }];
    await tab();
    await pass(20_000);
    expect(asked).toHaveLength(1);
    await pass(40_000);
    expect(asked).toHaveLength(2);
    expect(shown).toHaveLength(0);
    // Allowed since: what it wasn't told of isn't news anymore.
    FakeNotification.permission = "granted";
    next = [{ notices: [said("a")] }];
    await pass(60_000);
    expect(shown).toHaveLength(0);
  });

  it("asks soon after something came by the live stream, and right after when it was being asked already", async () => {
    const page = await tab();
    page.somethingCame();
    await pass(1_499);
    expect(asked).toHaveLength(1);
    await pass(1);
    expect(asked).toHaveLength(2);

    let answer: (r: Response) => void = () => undefined;
    fetched.mockImplementationOnce(async () => {
      asked.push("held up");
      return new Promise<Response>((r) => (answer = r));
    });
    page.somethingCame();
    await pass(1_500);
    expect(asked).toHaveLength(3);
    page.somethingCame();
    await pass(5_000);
    expect(asked).toHaveLength(3);
    answer(Response.json({ now: "2026-12-25T11:00:00.000Z", waiting: 0, notices: [] }));
    await pass(0);
    expect(asked).toEqual([null, "2026-12-25T10:00:00.000Z", "held up", "2026-12-25T11:00:00.000Z"]);
  });

  it("goes on after an error, waits while offline, and asks at once when it's back", async () => {
    await tab();
    status = 500;
    await pass(20_000);
    expect(asked).toHaveLength(2);
    status = 200;
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await pass(60_000);
    expect(asked).toHaveLength(2);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    window.dispatchEvent(new Event("online"));
    await pass(0);
    expect(asked).toHaveLength(3);
    // It asks from the last time it had an answer.
    expect(asked[2]).toBe("2026-12-25T10:00:00.000Z");
  });

  it("stops when they're signed out", async () => {
    await tab();
    status = 401;
    await pass(20_000);
    expect(asked).toHaveLength(2);
    await pass(120_000);
    expect(asked).toHaveLength(2);
  });
});

describe("with more than one tab", () => {
  it("one asks for them all; when it closes, the next one goes on from where it was", async () => {
    withLocks(locks());
    next = [{ waiting: 4 }, { waiting: 4, notices: [said("a")] }];
    const first = await tab();
    await tab();
    expect(asked).toEqual([null]);
    await pass(ROUND);
    expect(asked).toHaveLength(2);
    expect(shown).toHaveLength(1);
    next = [{ waiting: 4, notices: [said("a"), said("b")] }];
    first.stop();
    await pass(150);
    expect(asked).toEqual([null, "2026-12-25T10:00:00.000Z", "2026-12-25T10:00:01.000Z"]);
    expect(shown.map((n) => n.title)).toEqual(["from a", "from b"]);
  });

  it("the others take the number from the one that asks", async () => {
    withLocks({ request: () => new Promise(() => undefined) });
    const { waiting } = await tab();
    const seen = vi.fn();
    const { createElement, act } = await import("react");
    const { createRoot } = await import("react-dom/client");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const Badge = () => (seen(waiting.useWaiting()), null);
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Badge)));
    expect(seen).toHaveBeenLastCalledWith(0);
    const key = `spector-messages:${ME}:notices`;
    localStorage.setItem(key, JSON.stringify({ now: null, waiting: 7, told: [] }));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
    expect(seen).toHaveBeenLastCalledWith(7);
    act(() => root.unmount());
  });
});
