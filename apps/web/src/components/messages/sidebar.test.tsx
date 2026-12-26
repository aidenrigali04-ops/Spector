// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { Sidebar, SidebarRow } from "@/server/messages/sidebar";

/* The sidebar as its owner arranges it: what it shows, its menus, dragging, and its keys. */

const ok = async () => ({ ok: true, data: null });
const server = {
  setMuted: vi.fn(ok),
  setNotify: vi.fn(ok),
  placeConversation: vi.fn(ok),
  orderSections: vi.fn(ok),
  deleteSection: vi.fn(ok),
  savePrefs: vi.fn(ok),
  readConversation: vi.fn(ok),
  saveSection: vi.fn(async () => ({ ok: true, data: "s3" })),
  readEverything: vi.fn(async () => ({ ok: true, data: { places: [], threads: [] } }) as unknown),
  unreadEverything: vi.fn(ok),
  leaveChannel: vi.fn(ok),
};
vi.mock("@/server/messages/sidebar-actions", () => server);
vi.mock("@/server/messages/channel-actions", () => server);
vi.mock("@/server/messages/people-actions", () => ({ openDirect: vi.fn() }));
const router = { push: vi.fn(), refresh: vi.fn() };
let path = "/messages/c1";
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => path, useParams: () => ({ channel: /\/([a-z]\d)$/.exec(path)?.[1] }) }));
const shell = { notify: vi.fn(), openShortcuts: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const live = { presence: { sam: { state: "active" }, priya: { state: "active", pausedUntil: "2026-12-25T18:00:00Z" } }, here: "active", reload: vi.fn(), shownTo: (asOf: string) => asOf };
vi.mock("./live", () => ({ useLive: () => live }));
const openSearch = vi.fn();
vi.mock("./search-box", () => ({ useSearch: () => ({ open: openSearch }) }));

const { MessagesSidebar } = await import("./sidebar");
const { AskProvider, useAsk } = await import("./ask");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

const row = (id: string, label: string, more: Partial<SidebarRow> = {}): SidebarRow => ({ id, label, kind: "open", isPrivate: false, unread: 0, mentions: 0, muted: false, notify: null, sectionId: null, lastMessageAt: null, peerId: null, alone: false, ...more });
const ROWS = [
  row("c1", "firm-general", { kind: "general" }),
  row("c2", "bellhaven", { kind: "client", unread: 2 }),
  row("c3", "vendor-nda", { kind: "private", isPrivate: true, sectionId: "s1", unread: 4, mentions: 1 }),
  row("c4", "random", { muted: true, unread: 9 }),
  row("d1", "Sam Reyes", { kind: "dm", peerId: "sam", unread: 3, lastMessageAt: "2026-12-24T15:00:00Z" }),
  row("d2", "Priya Natarajan", { kind: "dm", peerId: "priya", lastMessageAt: "2026-12-25T15:00:00Z" }),
];
const SECTIONS = [
  { id: "s1", name: "Trial prep" },
  { id: "s2", name: "Someday" },
];
const PREFS: MessagePrefs = { notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true };

const READ_AT = "2026-12-25T15:30:00Z";

let say: (to: Partial<Sidebar>) => Promise<void>;
let asked: unknown;
function Asked() {
  const now = useAsk().asked;
  useEffect(() => void (asked = now));
  return null;
}
function Side({ data: first, prefs }: { data: Sidebar; prefs: MessagePrefs }) {
  const [data, setData] = useState(first);
  // What the server says once it's asked again.
  // eslint-disable-next-line react-hooks/globals -- a test's own handle
  say = (to) => act(async () => setData((d) => ({ ...d, ...to })));
  return <MessagesSidebar firmName="Marrow & Lisle LLP" data={data} prefs={prefs} unreadThreads={0} due={0} people={[]} me="dana" />;
}

let root: Root;
const show = (data: Partial<Sidebar> = {}, prefs: Partial<MessagePrefs> = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <AskProvider>
          <Side data={{ rows: ROWS, sections: SECTIONS, ready: true, asOf: READ_AT, ...data }} prefs={{ ...PREFS, ...prefs }} />
          <Asked />
        </AskProvider>
      </TooltipProvider>,
    ),
  );

const all = <E extends HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<E>(selector)];
const sections = () => all("[data-section]").map((s) => s.querySelector("h3")!.textContent);
const section = (id: string) => document.querySelector<HTMLElement>(`[data-section="${id}"]`)!;
const names = (id: string) => all("[data-conversation]", section(id)).map((a) => a.textContent);
const link = (id: string) => document.querySelector<HTMLElement>(`[data-conversation="${id}"]`)!;
const text = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
const item = (name: string) => all('[role^="menuitem"]').find((i) => text(i) === name)!;
const button = (name: string) => all("button").find((b) => text(b) === name)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const press = (key: string, more: KeyboardEventInit = {}, on: EventTarget = document.activeElement ?? document.body) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })));
const rightClick = (el: Element) => act(async () => void el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 60 })));
/** Opens a menu that a button has. */
const openMenu = (el: HTMLElement) => act(async () => (el.focus(), void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))));
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r)));

beforeEach(() => {
  path = "/messages/c1";
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("what it shows", () => {
  it("your sections first, then Channels by name and direct messages by the latest", async () => {
    await show();
    expect(sections()).toEqual(["Trial prep", "Someday", "Channels", "Direct messages", "Spector"]);
    expect(names("s1")).toEqual(["vendor-nda channel, 1 mention"]);
    expect(section("s2").textContent).toContain("Drag a conversation here, or choose Move to in its menu");
    expect(names("channels")).toEqual(["bellhaven channel, unread", "firm-general channel", "random channel, muted"]);
    expect(names("direct")).toEqual(["Priya Natarajan, active, notifications paused", "Sam Reyes, active, 3 unread"]);
    expect(all("[data-unread]").map((a) => a.dataset.conversation ?? text(a))).toEqual(["Unreads, something new", "c3", "c2", "d1"]);
    expect(link("c1").getAttribute("aria-current")).toBe("page");
  });

  it("a closed section keeps what's unread in it, and Unread only leaves out the rest", async () => {
    await show({}, { shut: ["channels"] });
    expect(names("channels")).toEqual(["bellhaven channel, unread", "firm-general channel"]);
    await click(button("Channels"));
    expect(names("channels")).toHaveLength(3);
    expect(server.savePrefs).toHaveBeenLastCalledWith({ shut: [] });

    await openMenu(button("Marrow & Lisle LLP"));
    await click(item("Show unread conversations only"));
    expect(sections()).toEqual(["Trial prep", "Channels", "Direct messages", "Spector"]);
    expect(names("direct")).toEqual(["Sam Reyes, active, 3 unread"]);
    expect(server.savePrefs).toHaveBeenLastCalledWith({ unreadsOnly: true });
    await click(button("Show all"));
    expect(names("direct")).toHaveLength(2);
  });

  it("before the database has channels of your own making, it's as it was", async () => {
    await show({ sections: [], ready: false });
    expect(button("Marrow & Lisle LLP")).toBeUndefined();
    expect(document.querySelector("h2")!.textContent).toBe("Marrow & Lisle LLP");
    expect(all("a").map(text)).not.toContain("Unreads, something new");
    await rightClick(link("c2"));
    expect(all('[role="menu"]')).toHaveLength(0);
    await click(button("Channels"));
    expect(names("channels")).toEqual(["bellhaven channel, unread", "firm-general channel", "vendor-nda channel, 1 mention"]);
    expect(server.savePrefs).not.toHaveBeenCalled();
  });
});

describe("a conversation's menu", () => {
  it("mutes it at once, and keeps it so when the server says the same", async () => {
    await show();
    await rightClick(link("c2"));
    expect(text(document.querySelector('[role="menu"]')!)).toBe("bellhaven");
    await click(item("Mute"));
    expect(names("channels")[0]).toBe("bellhaven channel, muted");
    expect(server.setMuted).toHaveBeenCalledWith("c2", true);
    expect(live.reload).toHaveBeenCalled();
    await say({ rows: ROWS.map((r) => (r.id === "c2" ? { ...r, muted: true } : r)) });
    expect(names("channels")[0]).toBe("bellhaven channel, muted");
    await rightClick(link("c2"));
    expect(item("Unmute")).toBeDefined();
  });

  it("keeps a change over a reading that began before it was saved, and lets go of it at the next", async () => {
    await show();
    await rightClick(link("c2"));
    await click(item("Mute"));
    await settle();
    // Read before the change, and here after it.
    await say({ rows: [...ROWS] });
    expect(names("channels")[0]).toBe("bellhaven channel, muted");
    // Unmuted meanwhile in another window.
    await say({ rows: [...ROWS] });
    expect(names("channels")[0]).toBe("bellhaven channel, unread");
  });

  it("takes back what's refused, and says why", async () => {
    server.setMuted.mockResolvedValueOnce({ ok: false, error: "That conversation isn't open to you." } as never);
    await show();
    await rightClick(link("c2"));
    await click(item("Mute"));
    await settle();
    expect(names("channels")[0]).toBe("bellhaven channel, unread");
    expect(shell.notify).toHaveBeenCalledWith("That conversation isn't open to you.", { tone: "danger" });
  });

  it("opens from the keyboard, and gives it back", async () => {
    await show();
    link("d1").focus();
    await press("F10", { shiftKey: true });
    expect(text(document.querySelector('[role="menu"]')!)).toBe("Sam Reyes");
    // Nobody leaves a direct message.
    expect(item("Leave channel")).toBeUndefined();
    await click(item("Mark as read"));
    await settle();
    // As far as the page has shown it: what comes meanwhile stays new.
    expect(server.readConversation).toHaveBeenCalledWith("d1", { asOf: READ_AT });
    expect(names("direct")[1]).toBe("Sam Reyes, active");
    expect(document.activeElement).toBe(link("d1"));
  });

  it("sets when it notifies you, and says what you have otherwise", async () => {
    await show();
    await rightClick(link("d1"));
    await click(item("Notify me about"));
    expect(all('[role="menuitemradio"]').map(text)).toEqual(["Default: all messages", "All messages", "Mentions", "Nothing"]);
    await click(item("Nothing"));
    expect(server.setNotify).toHaveBeenCalledWith("d1", "nothing");
  });

  it("moves it to a section of yours, or to a new one that's named first", async () => {
    await show();
    await rightClick(link("c2"));
    await click(item("Move to"));
    await click(item("Someday"));
    expect(names("s2")).toEqual(["bellhaven channel, unread"]);
    expect(server.placeConversation).toHaveBeenCalledWith("c2", "s2");

    await rightClick(link("d2"));
    await click(item("Move to"));
    await click(item("New section"));
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await type(field, "Depositions");
    await press("Enter", {}, field);
    await settle();
    expect(server.saveSection).toHaveBeenCalledWith(null, "Depositions");
    expect(server.placeConversation).toHaveBeenLastCalledWith("d2", "s3");
  });

  it("leaves a public channel at once, and asks before a private one", async () => {
    await show();
    await rightClick(link("c1"));
    // Everyone is in it.
    expect(item("Leave channel")).toBeUndefined();
    await press("Escape");
    await rightClick(link("c4"));
    await click(item("Leave channel"));
    await settle();
    expect(server.leaveChannel).toHaveBeenLastCalledWith("c4");
    expect(shell.notify).toHaveBeenLastCalledWith("You left #random");

    await rightClick(link("c3"));
    await click(item("Leave channel"));
    await settle();
    expect(server.leaveChannel).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("only someone in it can add you back");
    await click(all('[role="dialog"] button').find((b) => text(b) === "Leave channel")!);
    expect(server.leaveChannel).toHaveBeenLastCalledWith("c3");
  });

  it("says so when you're the last in a private channel", async () => {
    await show({ rows: ROWS.map((r) => (r.id === "c3" ? { ...r, alone: true } : r)) });
    await rightClick(link("c3"));
    await click(item("Leave channel"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("You’re the only one in it. Once you leave, nobody can read it");
  });
});

describe("a section's menu", () => {
  it("renames it, and moves it among yours", async () => {
    await show();
    await rightClick(section("s1").querySelector("h3")!);
    expect(item("Move up")).toBeUndefined();
    await click(item("Move down"));
    expect(sections().slice(0, 2)).toEqual(["Someday", "Trial prep"]);
    expect(server.orderSections).toHaveBeenCalledWith(["s2", "s1"]);

    await rightClick(section("s1").querySelector("h3")!);
    await click(item("Rename"));
    const field = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    expect(field.value).toBe("Trial prep");
    await type(field, "Hearings");
    await press("Enter", {}, field);
    expect(server.saveSection).toHaveBeenCalledWith("s1", "Hearings");
  });

  it("deletes an empty one at once, and says first where the others' conversations go", async () => {
    await show();
    await rightClick(section("s2").querySelector("h3")!);
    await click(item("Delete section"));
    expect(server.deleteSection).toHaveBeenCalledWith("s2");
    expect(sections()).not.toContain("Someday");

    await rightClick(section("s1").querySelector("h3")!);
    await click(item("Delete section"));
    await settle();
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("The conversation in it goes back to Channels.");
    await click(all('[role="dialog"] button').find((b) => text(b) === "Delete section")!);
    expect(server.deleteSection).toHaveBeenLastCalledWith("s1");
    expect(names("channels")).toContain("vendor-nda channel, 1 mention");
  });
});

describe("dragging", () => {
  const drag = async (from: Element, to: Element) => {
    const dataTransfer = { setData: vi.fn(), effectAllowed: "", dropEffect: "" };
    const send = async (type: string, el: Element) => {
      const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer });
      await act(async () => void el.dispatchEvent(e));
      return e.defaultPrevented;
    };
    await send("dragstart", from);
    const lands = await send("dragover", to);
    if (lands) await send("drop", to);
    await send("dragend", from);
    return lands;
  };

  it("puts a conversation in a section of yours, or back where it began", async () => {
    await show();
    expect(await drag(link("d1"), section("s2"))).toBe(true);
    expect(names("s2")).toEqual(["Sam Reyes, active, 3 unread"]);
    expect(server.placeConversation).toHaveBeenLastCalledWith("d1", "s2");
    // A person isn't a channel.
    expect(await drag(link("d1"), section("channels"))).toBe(false);
    expect(await drag(link("d1"), section("direct"))).toBe(true);
    expect(server.placeConversation).toHaveBeenLastCalledWith("d1", null);
    expect(await drag(link("c3"), section("s1"))).toBe(false);
  });

  it("moves a section to where another is, or after the last", async () => {
    await show({ sections: [...SECTIONS, { id: "s9", name: "Billing" }] });
    const heading = (id: string) => section(id).querySelector("h3")!;
    await drag(heading("s9"), section("s1"));
    expect(sections().slice(0, 3)).toEqual(["Billing", "Trial prep", "Someday"]);
    await drag(heading("s9"), section("s2"));
    expect(sections().slice(0, 3)).toEqual(["Trial prep", "Someday", "Billing"]);
    await drag(heading("s1"), section("channels"));
    expect(server.orderSections).toHaveBeenLastCalledWith(["s2", "s9", "s1"]);
    expect(await drag(heading("s1"), section("direct"))).toBe(false);
  });
});

describe("by the keyboard alone", () => {
  it("goes from conversation to conversation in the order you have them, and among the unread ones", async () => {
    await show();
    await press("ArrowDown", { altKey: true });
    expect(router.push).toHaveBeenLastCalledWith("/messages/c4");
    await press("ArrowUp", { altKey: true });
    expect(router.push).toHaveBeenLastCalledWith("/messages/c2");
    await press("ArrowDown", { altKey: true, shiftKey: true });
    expect(router.push).toHaveBeenLastCalledWith("/messages/d1");
    await press("ArrowUp", { altKey: true, shiftKey: true });
    expect(router.push).toHaveBeenLastCalledWith("/messages/c2");
  });

  it("opens the views, New message and the shortcuts", async () => {
    await show();
    for (const [key, to] of [
      ["A", "unreads"],
      ["L", "channels"],
      ["T", "threads"],
      ["K", "dms"],
      ["M", "activity"],
    ] as const) {
      await press(key, { metaKey: true, shiftKey: true });
      expect(router.push).toHaveBeenLastCalledWith(`/messages/${to}`);
    }
    await press("/", { metaKey: true });
    expect(shell.openShortcuts).toHaveBeenCalledTimes(1);
    await press("n", { metaKey: true });
    expect(asked).toEqual({ what: "message" });
  });

  it("marks everything read, and takes it back", async () => {
    const places = [{ channelId: "c2", lastReadMessageId: null }];
    server.readEverything.mockResolvedValueOnce({ ok: true, data: { places, threads: [] } });
    await show();
    await press("Escape", { shiftKey: true });
    const [said, { undo }] = shell.notify.mock.lastCall! as [string, { undo: { run: () => Promise<boolean>; done: string } }];
    expect(said).toBe("Everything is marked as read");
    expect(server.readEverything).toHaveBeenCalledWith(READ_AT);
    await act(async () => expect(await undo.run()).toBe(true));
    expect(server.unreadEverything).toHaveBeenCalledWith({ places, threads: [] });
    await press("Escape", { shiftKey: true });
    expect(shell.notify).toHaveBeenLastCalledWith("You’re up to date");
  });
});
