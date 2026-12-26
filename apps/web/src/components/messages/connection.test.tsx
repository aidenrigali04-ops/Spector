// @vitest-environment jsdom
import { textBody, type MessageRow } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/* Messages without a connection: the band that says so, staying on the page, and sending from elsewhere in Spector. */

let me = "";
vi.mock("@/components/viewer", () => ({ useViewerOrNull: () => ({ id: me }) }));
const shell = { notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const { Connection, useGo } = await import("./connection");
const { outboxOf } = await import("./outbox");
const { WaitingMessages } = await import("./waiting-messages");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const row = (text: string): MessageRow => ({
  id: `pending-${text}`,
  channelId: "c",
  authorId: me,
  authorKind: "member",
  kind: "message",
  body: textBody(text),
  bodyText: text,
  clientMsgId: text,
  createdAt: new Date().toISOString(),
  editedAt: null,
  deletedAt: null,
  pending: "sending",
});
let root: Root;
const show = (what: React.ReactNode) => act(async () => root.render(what));
const says = () => document.querySelector('[role="status"]')?.textContent;
const online = (on: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(on);
  return act(async () => void window.dispatchEvent(new Event(on ? "online" : "offline")));
};
/** Spector answers every send the same way. */
const answering = (status: number, body: unknown = {}) => {
  const fetching = vi.fn(async () => ({ status, json: async () => body }));
  vi.stubGlobal("fetch", fetching);
  return fetching;
};
const post = (text: string) => act(async () => void outboxOf(me).post(row(text)));
/** A click a person made, and whether the page is left alone by it. */
const click = async (el: Element, init: MouseEventInit = {}) => {
  const e = new MouseEvent("click", { bubbles: true, cancelable: true, ...init });
  // jsdom has nowhere to go.
  const stop = (x: Event) => (held = x.defaultPrevented) || x.preventDefault();
  let held = false;
  document.body.addEventListener("click", stop, { once: true });
  await act(async () => void el.dispatchEvent(e));
  return held;
};

let people = 0;
beforeEach(() => {
  me = `dana-${++people}`;
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("the band over Messages", () => {
  it("says you're offline, how many messages wait, and goes with the connection back", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await show(<Connection />);
    expect(says()).toBe("");
    await online(false);
    expect(says()).toBe("You’re offline. Messages you write go out when you’re back.");
    await post("one");
    expect(says()).toBe("You’re offline. 1 message goes out when you’re back.");
    await post("two");
    expect(says()).toBe("You’re offline. 2 messages go out when you’re back.");
    answering(200, { ok: true, data: row("stored") });
    await online(true);
    expect(says()).toBe("");
  });

  it("says Spector can't be reached, and tries now when asked", async () => {
    const fetching = answering(503);
    await show(<Connection />);
    await post("one");
    expect(says()).toBe("Can’t reach Spector. 1 message goes out once it answers.Try now");
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Try now")!.click());
    expect(fetching).toHaveBeenCalledTimes(2);
    // Deleted, there's nothing to wait for.
    await act(async () => outboxOf(me).drop("one"));
    expect(says()).toBe("");
  });

  it("leads to signing in when that's what's missing", async () => {
    answering(401);
    await show(<Connection />);
    await post("one");
    expect(says()).toBe("You’re signed out. 1 message goes out once you sign in.Sign in");
    expect(document.querySelector("a")!.getAttribute("href")).toBe("/sign-in");
  });
});

describe("a link followed without a connection", () => {
  const there = "/messages/x";
  const Away = (p: React.ComponentProps<"a">) => <a {...p} />;
  const page = (
    <>
      <Connection />
      <Away id="in" href={there}>
        <span>x</span>
      </Away>
      <a id="here" href="#content">
        Skip to content
      </a>
      <Away id="tab" href={there} target="_blank">
        In a new tab
      </Away>
    </>
  );
  const el = (id: string) => document.getElementById(id)!;

  it("stays on the page, and says why", async () => {
    await show(page);
    expect(await click(el("in").firstElementChild!)).toBe(false);
    await online(false);
    expect(await click(el("in").firstElementChild!)).toBe(true);
    expect(shell.notify).toHaveBeenCalledWith("You’re offline. That opens once you’re back.");
    // Those that take nothing away go on.
    expect(await click(el("here"))).toBe(false);
    expect(await click(el("tab"))).toBe(false);
    expect(await click(el("in"), { metaKey: true })).toBe(false);
    await online(true);
  });

  it("does the same from a key or a button", async () => {
    const Go = () => {
      const go = useGo();
      return <button onClick={() => go(there)}>Go</button>;
    };
    await show(<Go />);
    await online(false);
    await click(document.querySelector("button")!);
    expect(router.push).not.toHaveBeenCalled();
    expect(shell.notify).toHaveBeenCalledWith("You’re offline. That opens once you’re back.");
    await online(true);
    await click(document.querySelector("button")!);
    expect(router.push).toHaveBeenCalledWith(there);
  });
});

describe("a page asked for as the connection goes", () => {
  const forPage = { headers: { rsc: "1" } };
  const lost = () => Promise.reject(new TypeError("Failed to fetch"));
  /** Whether it's still waited for, and what came. */
  const watch = (asked: Promise<unknown>) => {
    const seen: { came?: unknown; failed?: boolean } = {};
    asked.then(
      (came) => (seen.came = came),
      () => (seen.failed = true),
    );
    return seen;
  };
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("is asked for again until it comes, and Messages says it can't reach Spector meanwhile", async () => {
    const fetching = vi.fn<(...a: unknown[]) => Promise<unknown>>(lost);
    vi.stubGlobal("fetch", fetching);
    await show(<Connection />);
    const page = watch(window.fetch("/messages/x", forPage));
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(fetching).toHaveBeenCalledTimes(1);
    expect(says()).toBe("");
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(fetching).toHaveBeenCalledTimes(2);
    expect(says()).toBe("Can’t reach Spector. Messages you write go out once it answers.Try now");
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(page).toEqual({});
    // The browser says there's a connection again: it isn't waited for any longer.
    const before = fetching.mock.calls.length;
    fetching.mockResolvedValue("the page");
    await online(true);
    expect(fetching).toHaveBeenCalledTimes(before + 1);
    expect(page).toEqual({ came: "the page" });
    expect(says()).toBe("");
  });

  it("is let go by whoever asked, and nothing else that's fetched is asked for twice", async () => {
    const fetching = vi.fn(lost);
    vi.stubGlobal("fetch", fetching);
    await show(<Connection />);
    const stop = new AbortController();
    stop.abort();
    const asked = [
      window.fetch("/messages/x", { ...forPage, signal: stop.signal }),
      // A page that may be opened later, a server action, and what Messages sends itself.
      window.fetch("/messages/x", { headers: { rsc: "1", "next-router-prefetch": "1" } }),
      window.fetch("/messages/x", { method: "POST", headers: { "next-action": "4029" }, body: "[]" }),
      window.fetch("/api/messages/post", { method: "POST" }),
      window.fetch(new URL("https://spector.test/api/health")),
    ].map(watch);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked).toEqual(asked.map(() => ({ failed: true })));
    expect(fetching).toHaveBeenCalledTimes(asked.length);
    await show(null);
    expect(window.fetch).toBe(fetching);
  });
});

describe("what waited, on another page of Spector", () => {
  it("goes out from there", async () => {
    const fetching = answering(200, { ok: true, data: row("stored") });
    await show(<WaitingMessages />);
    expect(fetching).not.toHaveBeenCalled();
    me = `dana-${++people}`;
    localStorage.setItem(`spector-messages:${me}:unsent/one`, JSON.stringify({ row: row("one") }));
    await show(<WaitingMessages key={me} />);
    await vi.waitFor(() => expect(fetching).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(localStorage).toHaveLength(0));
  });
});
