// @vitest-environment jsdom
import { act, createRef, useState } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";
import type { MessagePrefs } from "@/server/messages/prefs";

/* Messages on a phone: the tabs, Home, the way back, and what the keyboard does there. */

const router = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() };
let path = "/messages/home";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => path, useParams: () => ({ channel: path.split("/")[2] }) }));
vi.mock("next/link", () => ({ default: ({ onClick, ...p }: React.ComponentProps<"a">) => <a {...p} onClick={(e) => (onClick?.(e), followed(e.defaultPrevented ? null : p.href!), e.preventDefault())} /> }));
/** Where a link led, or null when something else was done instead. */
const followed = vi.fn<(href: string | null) => void>();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));
vi.mock("@/server/messages/actions", () => ({ saveDraft: vi.fn(async () => {}), setTyping: vi.fn(async () => {}) }));
vi.mock("@/server/messages/people-actions", () => ({ setStatus: vi.fn(), setAway: vi.fn(), openDirect: vi.fn() }));
vi.mock("@/server/messages/sidebar-actions", () => ({}));
vi.mock("@/server/messages/channel-actions", () => ({}));
vi.mock("./live", () => ({ useLive: () => ({ presence: {}, here: "active", reload: vi.fn(), countedAt: vi.fn() }) }));
vi.mock("./search-box", () => ({ useSearch: () => ({ open: vi.fn() }) }));

const { Composer } = await import("./composer");
const { MessagesRail } = await import("./messages-rail");
const { Back, OpenWhenWide, useStep, useWriting } = await import("./phone");
const { isView } = await import("./places");
const { MessagesSidebar } = await import("./sidebar");

/** The window, and what it's worked with. */
let window_ = { narrow: true, touch: true };
const listening = new Set<() => void>();
const turn = (to: Partial<typeof window_>) =>
  act(async () => {
    window_ = { ...window_, ...to };
    for (const tell of listening) tell();
  });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("width") ? window_.narrow : window_.touch;
    },
    addEventListener: (_: string, tell: () => void) => listening.add(tell),
    removeEventListener: (_: string, tell: () => void) => listening.delete(tell),
  })) as unknown as typeof window.matchMedia;
});

/** How often the browser went back, or forward. Counted before anyone keeps that to themselves. */
let pops = 0;
window.addEventListener("popstate", () => pops++, true);

let root: Root;
const show = (view: React.ReactNode) => act(async () => root.render(<TooltipProvider>{view}</TooltipProvider>));
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const link = (name: string, at = 0) => [...document.querySelectorAll("a")].filter((a) => (a.getAttribute("aria-label") ?? a.textContent) === name)[at]!;

beforeEach(() => {
  window_ = { narrow: true, touch: true };
  path = "/messages/home";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  delete (window as { navigation?: unknown }).navigation;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("tells a list from a conversation by its address", () => {
  expect(["/messages", "/messages/home", "/messages/search", "/messages/later"].every(isView)).toBe(true);
  expect(isView("/messages/0190a5c4-7f3e-7c55-9d0c-3f0f2a1b9c11")).toBe(false);
});

describe("the way back", () => {
  const visited = (...urls: (string | null)[]) => Object.assign(window, { navigation: { currentEntry: { index: urls.length }, entries: () => [...urls.map((url) => ({ url })), { url: location.href }] } });

  it("goes back to where you were in Messages, as you left it", async () => {
    visited("https://spector.example/clients", "https://spector.example/messages/activity");
    await show(<Back />);
    await click(link("Back"));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(followed).toHaveBeenLastCalledWith(null);
  });

  it("leads Home when you came from elsewhere, or the browser can't say", async () => {
    visited("https://spector.example/clients");
    await show(<Back />);
    await click(link("Back"));
    visited();
    await click(link("Back"));
    delete (window as { navigation?: unknown }).navigation;
    await click(link("Back"));
    expect(followed.mock.calls).toEqual([["/messages/home"], ["/messages/home"], ["/messages/home"]]);
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe("what covers the page", () => {
  /** Something that covers the page, closed by its own button, by one that opens the other, or by going elsewhere. */
  function Cover({ name = "", also }: { name?: string; also?: () => void }) {
    const [open, setOpen] = useState(false);
    const step = useStep(() => setOpen(false));
    const shut = () => (setOpen(false), step.drop());
    return (
      <>
        <button onClick={() => (step.take(), setOpen(true))}>Open{name}</button>
        {open ? (
          <>
            <button onClick={() => step.leave() || setOpen(false)}>Close{name}</button>
            <button onClick={shut}>Shut{name}</button>
            <button onClick={() => (shut(), also?.())}>On{name}</button>
            <button onClick={() => step.go("/messages/c9")}>Go{name}</button>
          </>
        ) : null}
      </>
    );
  }
  const Page = () => <Cover />;
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  /** The browser goes back a moment later. */
  const closed = () => act(() => vi.waitFor(() => expect(button("Close")).toBeUndefined()));

  it("is closed by Back, which leaves the page under it as it is", async () => {
    const router = vi.fn();
    window.addEventListener("popstate", router);
    history.replaceState({ page: "as it was" }, "");
    const entries = history.length;
    await show(<Page />);
    await click(button("Open")!);
    expect(history.length).toBe(entries + 1);
    // The router keeps its own word on the page in the history, and it's newer by now.
    history.replaceState({ page: "as it is" }, "");
    await show(<Page />);
    history.back();
    await closed();
    expect(router).not.toHaveBeenCalled();
    expect(history.state).toEqual({ page: "as it is" });

    // Closed from the page, it's the same step back.
    await click(button("Open")!);
    await click(button("Close")!);
    await closed();
    expect(router).not.toHaveBeenCalled();
    window.removeEventListener("popstate", router);
  });

  it("is no step where both fit", async () => {
    window_.narrow = false;
    const entries = history.length;
    await show(<Page />);
    await click(button("Open")!);
    expect(history.length).toBe(entries);
    await click(button("Close")!);
    expect(button("Close")).toBeUndefined();
  });

  const gone = (name: string) => act(() => vi.waitFor(() => expect(button(name)).toBeUndefined()));
  /** How many steps the browser is past the page. */
  const pushing = () => {
    const from = pops;
    const pushes = vi.spyOn(history, "pushState");
    return () => pushes.mock.calls.length - (pops - from);
  };

  it("is closed one at a time, the last opened first", async () => {
    const depth = pushing();
    await show(
      <>
        <Cover name=" thread" />
        <Cover name=" actions" />
      </>,
    );
    await click(button("Open thread")!);
    await click(button("Open actions")!);
    expect(depth()).toBe(2);
    history.back();
    await gone("Close actions");
    expect(button("Close thread")).toBeDefined();
    history.back();
    await gone("Close thread");
    expect(depth()).toBe(0);
  });

  it("takes its step along when it closes by itself, or leaves it to what's opened from it", async () => {
    const depth = pushing();
    await show(
      <>
        <Cover name=" thread" />
        <Cover name=" actions" also={() => button("Open thread")!.click()} />
      </>,
    );
    await click(button("Open actions")!);
    await click(button("Shut actions")!);
    expect(button("Shut actions")).toBeUndefined();
    await act(() => vi.waitFor(() => expect(depth()).toBe(0)));

    await click(button("Open actions")!);
    await click(button("On actions")!);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    // The same step, and it's the thread's now.
    expect(depth()).toBe(1);
    expect(button("Close actions")).toBeUndefined();
    expect(button("Close thread")).toBeDefined();
    history.back();
    await gone("Close thread");
    expect(depth()).toBe(0);
  });

  it("gives its step to the page that's opened from it, so Back from there leads to the page it covered", async () => {
    const depth = pushing();
    await show(<Page />);
    await click(button("Open")!);
    await click(button("Go")!);
    expect(router.replace).toHaveBeenCalledWith("/messages/c9");
    expect(router.push).not.toHaveBeenCalled();
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(depth()).toBe(1);
    window_.narrow = false;
    await show(<Cover name=" again" />);
    await click(button("Open again")!);
    await click(button("Go again")!);
    expect(router.push).toHaveBeenCalledWith("/messages/c9");
  });
});

describe("what folds away when the keyboard leaves", () => {
  function Tools() {
    const { writing, keys } = useWriting();
    return (
      <>
        <div {...keys}>
          <textarea />
          <button>Send</button>
        </div>
        <button>Elsewhere</button>
        <output>{String(writing)}</output>
      </>
    );
  }
  const shown = () => document.querySelector("output")!.textContent;
  const focus = (el: string) => act(async () => document.querySelector<HTMLElement>(el)!.focus());
  const point = (type: string) => act(async () => void document.body.dispatchEvent(new Event(type, { bubbles: true })));
  const later = () => act(() => new Promise((r) => setTimeout(r, 5)));

  it("stays until the press that took the keyboard has landed", async () => {
    await show(<Tools />);
    expect(shown()).toBe("false");
    await focus("textarea");
    expect(shown()).toBe("true");
    await point("pointerdown");
    await focus("div + button");
    await later();
    expect(shown()).toBe("true");
    // The click comes right after this, before anything else.
    await act(async () => {
      document.body.dispatchEvent(new Event("pointerup", { bubbles: true }));
      expect(shown()).toBe("true");
    });
    await later();
    expect(shown()).toBe("false");
  });

  it("stays for that press when the keyboard was there before React was", async () => {
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(<Tools />);
    host.querySelector("textarea")!.focus();
    act(() => root.unmount());
    await act(async () => void (root = hydrateRoot(host, <Tools />)));
    await point("pointerdown");
    await focus("div + button");
    await later();
    expect(shown()).toBe("true");
    await point("pointerup");
    await later();
    expect(shown()).toBe("false");
  });

  it("goes with the Tab key, and stays for a move inside or straight back", async () => {
    await show(<Tools />);
    await focus("textarea");
    await focus("div > button");
    await later();
    expect(shown()).toBe("true");
    await focus("div + button");
    await focus("textarea");
    await later();
    expect(shown()).toBe("true");
    await focus("div + button");
    await later();
    expect(shown()).toBe("false");
  });
});

describe("Home", () => {
  const general = { id: "c1", kind: "general", label: "firm-general", isPrivate: false, unread: 0, mentions: 0, muted: false, notify: null, sectionId: null, lastMessageAt: null, peerId: null, alone: false } as const;
  const prefs = { notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true } satisfies MessagePrefs;
  const data = { reads: null, rows: [general], sections: [], asOf: "2026-12-25T15:30:00Z" };
  const sidebar = (due = 0) => (
    <MessagesSidebar
      firmName="Marrow & Lisle LLP"
      data={data}
      prefs={prefs}
      unreadThreads={0}
      due={due}
      people={[]}
      me="dana"
    />
  );

  it("is the sidebar as a page, with Later in it", async () => {
    await show(sidebar(2));
    expect(document.querySelector("h1")!.textContent).toBe("Marrow & Lisle LLP");
    expect(link("Later, 2 unread").getAttribute("href")).toBe("/messages/later");
    path = "/messages/c1";
    await show(sidebar());
    expect(document.querySelector("h1")).toBeNull();
    expect(link("firm-general channel").getAttribute("aria-current")).toBe("page");
  });

  it("marks Drafts & sent while a message in it wasn't sent, whether or not its conversation is listed", async () => {
    const kept = { row: { clientMsgId: "k", channelId: "walled", bodyText: "Hello", body: { content: [] }, createdAt: new Date().toISOString() }, error: "That conversation isn't open to you." };
    /** As another of the browser's tabs changes what's kept. */
    const elsewhere = (change: () => void) => act(async () => (change(), void window.dispatchEvent(new StorageEvent("storage", { key: null }))));
    await show(sidebar());
    expect(link("Drafts & sent")).toBeDefined();
    await elsewhere(() => localStorage.setItem("spector-messages:dana:unsent/k", JSON.stringify(kept)));
    expect(link("Drafts & sent, a message wasn’t sent").getAttribute("href")).toBe("/messages/drafts");
    await elsewhere(() => localStorage.clear());
    expect(link("Drafts & sent")).toBeDefined();
  });

  it("opens a conversation beside the list as soon as the window has room for both", async () => {
    await show(<OpenWhenWide channelId="c1" />);
    expect(router.replace).not.toHaveBeenCalled();
    await turn({ narrow: false });
    expect(router.replace).toHaveBeenCalledWith("/messages/c1");
  });

  it("is the tab for what's opened from it", async () => {
    const rail = () => <MessagesRail me={{ id: "dana", name: "Dana Okafor" }} counts={{ threads: 0, activity: 0, more: false, due: 0, dms: 0 }} timeZone="America/New_York" now="2026-12-22T16:00:00.000Z" />;
    // The second Home is the phone's.
    const marked = () => link("Home", 1).getAttribute("aria-current");
    for (const [at, home] of [["home", "page"], ["later", "page"], ["threads", "page"], ["dms", null], ["activity", null]] as const) {
      path = `/messages/${at}`;
      await show(rail());
      expect(marked(), at).toBe(home);
    }
    expect(link("Home", 1).getAttribute("href")).toBe("/messages/home");
  });
});

describe("writing with a finger", () => {
  const onSend = vi.fn();
  const field = () => document.querySelector("textarea")!;
  const type = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
    });
  /** Presses Enter. True when it's left to start a line. */
  const enter = async (more: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...more });
    await act(async () => void field().dispatchEvent(e));
    return !e.defaultPrevented;
  };
  const composer = (
    <Composer ref={createRef()} channel={{ id: "c", kind: "matter", title: "#bell", memberCount: 2 } as ChannelView} data={{ people: [], draft: null }} timeZone="America/New_York" onSend={onSend} onEditLast={() => {}} />
  );

  it("Enter starts a line, and Send sends", async () => {
    await show(composer);
    await type("See you at noon.");
    expect(await enter()).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Send")!);
    expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ typed: { text: "See you at noon.", mentions: [] } }));

    // With a keyboard that has the keys for both.
    await type("On my way.");
    expect(await enter({ metaKey: true })).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(2);
    await turn({ touch: false });
    await type("Here.");
    expect(await enter()).toBe(false);
    expect(onSend).toHaveBeenCalledTimes(3);
  });
});
