// @vitest-environment jsdom
import type { MessageRow } from "@spector/core/messages";
import { Activity, act, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The live stream across navigation. Next keeps the last conversations mounted but hidden (<Activity>), so coming back
 * to one shows it as it was left: the stream has to bring everything posted there since, and only once it's listening.
 */

const refresh = vi.fn();
const router = { refresh };
let address = "a";
vi.mock("next/navigation", () => ({ useParams: () => ({ channel: address }), useRouter: () => router }));
vi.mock("@/server/messages/actions", () => ({ reportPresence: async () => {} }));

const { LiveProvider, useLive } = await import("./live");

/** Every stream opened, newest last. */
let streams: FakeStream[] = [];
class FakeStream {
  static CLOSED = 2;
  readyState = 1;
  private on = new Map<string, ((e: MessageEvent) => void)[]>();
  constructor(readonly url: string) {
    streams.push(this);
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    this.on.set(type, [...(this.on.get(type) ?? []), fn]);
  }
  close() {
    this.readyState = 2;
  }
  emit(type: string, data: unknown, lastEventId = "") {
    act(() => {
      for (const fn of this.on.get(type) ?? []) fn({ data: JSON.stringify(data), lastEventId } as MessageEvent);
    });
  }
  get channel() {
    return new URL(this.url, "http://x").searchParams.get("channel");
  }
  get since() {
    return new URL(this.url, "http://x").searchParams.get("since");
  }
}
const open = () => streams.filter((s) => s.readyState !== FakeStream.CLOSED);
const message = (channelId: string, bodyText: string) => ({ message: { id: bodyText, channelId, bodyText } as MessageRow, authorName: null });

let shownTo: (asOf: string) => string;
function Shown() {
  const live = useLive();
  useEffect(() => void (shownTo = live.shownTo));
  return null;
}

/** A conversation as Conversation uses the stream: it follows from the time its page was read, while it's on screen. */
function Room({ id, asOf }: { id: string; asOf: string }) {
  const { follow, typing } = useLive();
  const [got, setGot] = useState<string[]>([]);
  const upTo = useRef(asOf);
  useEffect(
    () =>
      follow(
        id,
        upTo,
        (m) => setGot((g) => [...g, m.message.bodyText]),
        (gone) => setGot((g) => [...g, `closed ${gone.join()}`]),
      ),
    [follow, id],
  );
  return (
    <output data-room={id}>
      {got.join(",")}|{typing.channel === id ? typing.people.map((p) => p.name).join(",") : ""}
    </output>
  );
}

/** The sidebar, whose counts were read with this mark of what you've read. */
function Counts({ reads }: { reads: string | null }) {
  const { countedAt } = useLive();
  useEffect(() => countedAt(reads), [countedAt, reads]);
  return null;
}

let root: Root;
let reads: string | null = null;
const show = (at: string, rooms: string[] = ["a", "b"]) => {
  address = at;
  act(() =>
    root.render(
      <LiveProvider>
        <Counts reads={reads} />
        {rooms.map((id) => (
          <Activity key={id} mode={id === at ? "visible" : "hidden"}>
            <Room id={id} asOf={`read-${id}`} />
          </Activity>
        ))}
        <Shown />
      </LiveProvider>,
    ),
  );
};
const room = (id: string) => document.querySelector(`[data-room="${id}"]`)?.textContent;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  streams = [];
  reads = null;
  refresh.mockClear();
  vi.stubGlobal("EventSource", FakeStream);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the live stream", () => {
  it("starts from when the conversation's page was read, one stream at a time", () => {
    show("a");
    expect(open().map((s) => [s.channel, s.since])).toEqual([["a", "read-a"]]);
    show("b");
    expect(open().map((s) => [s.channel, s.since])).toEqual([["b", "read-b"]]);
    show("b");
    expect(open()).toHaveLength(1);
    expect(streams).toHaveLength(2);
  });

  it("picks a conversation up where it left off, however far the others have moved on", () => {
    show("a");
    open()[0]!.emit("message", message("a", "before"), "t1");
    show("b");
    open()[0]!.emit("activity", { channels: ["a"] }, "t2");
    open()[0]!.emit("activity", { channels: ["a"] }, "t9");
    show("a");
    expect(open().map((s) => [s.channel, s.since])).toEqual([["a", "t1"]]);
    open()[0]!.emit("message", message("a", "while away"), "t9");
    expect(room("a")).toBe("before,while away|");
  });

  it("waits for the conversation the address names, and streams the sidebar alone where there is none", () => {
    show("a", []);
    expect(streams).toHaveLength(0);
    address = "";
    show("", []);
    expect(open().map((s) => [s.channel, s.since])).toEqual([["", null]]);
  });

  it("reloads the sidebar for a message to a conversation that left the screen, and brings it on return", () => {
    show("a");
    open()[0]!.emit("ready", {}, "t1");
    show("", ["a"]);
    open()[0]!.emit("message", message("a", "unseen"), "t2");
    expect(room("a")).toBe("|");
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);
    show("a", ["a"]);
    expect(open().map((s) => [s.channel, s.since])).toEqual([["a", "t1"]]);
  });

  it("knows the last it has shown: what the page had, and what came to the conversation on screen since", () => {
    show("a");
    const at = (minute: number) => `2026-12-25T15:0${minute}:00Z`;
    expect(shownTo(at(1))).toBe(at(1));
    const said = (channel: string, minute: number) => ({ message: { ...message(channel, `at ${minute}`).message, createdAt: at(minute) }, people: [] });
    open()[0]!.emit("message", said("a", 3), "t3");
    // An edit of an older one doesn't take it back, and what's elsewhere hasn't been shown until the page is read again.
    open()[0]!.emit("message", said("a", 2), "t4");
    open()[0]!.emit("activity", { channels: ["b"] }, "t9");
    expect([shownTo(at(1)), shownTo(at(5))]).toEqual([at(3), at(5)]);
  });

  it("tells the conversation on screen which have closed, and reads the page again", () => {
    show("a");
    open()[0]!.emit("closed", { channels: ["a", "x"] });
    expect(room("a")).toBe("closed a,x|");
    show("", ["a"]);
    open()[0]!.emit("closed", { channels: ["a"] });
    expect(room("a")).toBe("closed a,x|");
    vi.advanceTimersByTime(300);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("opens again after an error page, which the browser gives up on, less often each time", () => {
    show("a");
    open()[0]!.emit("message", message("a", "one"), "t1");
    const fail = () => {
      const s = streams.at(-1)!;
      s.readyState = FakeStream.CLOSED;
      s.emit("error", {});
    };
    fail();
    expect(open()).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(3_000));
    expect(open().map((s) => [s.channel, s.since])).toEqual([["a", "t1"]]);
    fail();
    act(() => void vi.advanceTimersByTime(3_000));
    expect(open()).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(3_000));
    expect(open()).toHaveLength(1);
    // Answering resets the wait. A drop the browser retries by itself is left to it.
    open()[0]!.emit("ready", {}, "t2");
    const n = streams.length;
    open()[0]!.emit("error", {});
    act(() => void vi.advanceTimersByTime(60_000));
    expect(streams).toHaveLength(n);
  });

  it("reads the counts again when you've read something in another window, and not for what you read in this one", () => {
    const wait = () => act(() => void vi.advanceTimersByTime(5_000));
    reads = "one";
    show("a");
    open()[0]!.emit("read", { mark: "one" });
    wait();
    expect(refresh).not.toHaveBeenCalled();
    // Read here: the counts come with the new mark by the time it would be looked at.
    open()[0]!.emit("read", { mark: "two" });
    reads = "two";
    show("a");
    wait();
    expect(refresh).not.toHaveBeenCalled();
    open()[0]!.emit("read", { mark: "three" });
    wait();
    expect(refresh).toHaveBeenCalledTimes(1);
    // The counts read again are behind what was read since: that's the stream's to say, not theirs.
    reads = "two and a half";
    show("a");
    wait();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("notices what was read in another window before the counts were on the page, and nothing while the database can't say", () => {
    show("a");
    open()[0]!.emit("read", { mark: "two" });
    act(() => void vi.advanceTimersByTime(5_000));
    expect(refresh).not.toHaveBeenCalled();
    reads = "one";
    show("a");
    act(() => void vi.advanceTimersByTime(5_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("shows who is typing only in the conversation they're typing in", () => {
    show("a");
    open()[0]!.emit("typing", { people: [{ id: "p", name: "Priya" }] });
    expect(room("a")).toBe("|Priya");
    expect(room("b")).toBe("|");
    show("b");
    show("a");
    expect(room("a")).toBe("|");
  });
});
