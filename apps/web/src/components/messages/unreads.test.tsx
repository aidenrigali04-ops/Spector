// @vitest-environment jsdom
import type { MessageRow } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { FilesPage, FileThere } from "@/server/messages/panels";
import type { Colleague } from "@/server/messages/people";
import type { UnreadPlace } from "@/server/messages/unreads";
import type { LiveMessage, PersonState } from "./live";
import type { UnreadsScreenProps } from "./unreads-screen";

/* Unreads, Files and People: Messages' lists that go across conversations. */

const done = { ok: true, data: null };
const server = {
  readConversation: vi.fn(async (): Promise<unknown> => done),
  readEverything: vi.fn(async (): Promise<unknown> => ({ ok: true, data: { places: [{ id: "c1", was: null }], threads: [] } })),
  unreadEverything: vi.fn(async (): Promise<unknown> => done),
  moreFiles: vi.fn(),
  openDirect: vi.fn(async (): Promise<unknown> => ({ ok: true, data: "d9" })),
};
vi.mock("@/server/messages/sidebar-actions", () => server);
vi.mock("@/server/messages/people-actions", () => server);
vi.mock("@/server/messages/thread-actions", () => ({}));
vi.mock("@/server/messages/task-actions", () => ({}));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({}));
vi.mock("@/server/messages/actions", () => ({ ...server, recordPreviews: vi.fn(async () => []) }));
const router = { refresh: vi.fn(), push: vi.fn(), bfcacheId: "1" };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/messages/unreads" }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const shell = { openRecord: vi.fn(), notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));

let arrive: (m: LiveMessage) => void;
/** The stream says these aren't theirs to read anymore. */
let close: (channels: string[]) => void;
const live = {
  typing: { channel: "", people: [] },
  presence: {} as Record<string, PersonState>,
  here: "active" as PersonState["state"],
  reload: vi.fn(),
  shownTo: (asOf: string) => asOf,
  follow: (_: string, __: unknown, onMessage: typeof arrive, onClosed: typeof close) => {
    arrive = (m) => act(() => onMessage(m));
    close = (channels) => act(() => onClosed(channels));
    return () => {};
  },
};
vi.mock("./live", () => ({ useLive: () => live, typingLine: () => null }));

const { FilesScreen } = await import("./files-screen");
const { PeopleScreen } = await import("./people-screen");
const { UnreadsScreen } = await import("./unreads-screen");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

const zone = "America/New_York";
const now = "2026-12-22T16:00:00.000Z";
const authors = [
  { id: "dana", name: "Dana Okafor" },
  { id: "sam", name: "Sam Reyes" },
];
const row = (id: string, channelId: string, minute: number, extra: Partial<MessageRow> = {}): MessageRow => ({
  ...{ id, channelId, authorId: "sam", authorKind: "member", kind: "message", bodyText: id, clientMsgId: null, editedAt: null, deletedAt: null, reactions: [], pinned: false, files: [] },
  body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: id }] }] },
  createdAt: `2026-12-22T15:${String(minute).padStart(2, "0")}:00.000Z`,
  ...extra,
});
const place = (id: string, where: string, extra: Partial<UnreadPlace> = {}): UnreadPlace => ({ id, kind: "open", where, unread: 1, mentions: 0, memberCount: 3, canPost: true, onlyView: null, onHold: false, matterId: null, hasMore: false, was: null, newest: "last", ...extra });

let root: Root;
const show = (view: React.ReactNode) => act(async () => root.render(<TooltipProvider>{view}</TooltipProvider>));
const all = <E extends HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<E>(selector)];
const text = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
const button = (name: string) => all<HTMLButtonElement>("button").find((b) => text(b) === name)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

let visits = 0;
beforeEach(() => {
  router.bfcacheId = `unreads-${++visits}`;
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  localStorage.clear();
  live.presence = {};
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Unreads", () => {
  const data = {
    places: [place("d1", "Sam Reyes", { kind: "dm", unread: 1 }), place("c1", "#bellhaven", { unread: 2, was: "m0" })],
    messages: [row("m1", "c1", 10), row("m2", "c1", 12), row("m3", "d1", 20)],
    more: false,
  };
  const screen = (to: Partial<UnreadsScreenProps> = {}) => <UnreadsScreen {...data} authors={authors} asOf={now} me={authors[0]!} canModerate={false} timeZone={zone} now={now} {...to} />;
  const shown = () => all("main li, ul > li").filter((li) => li.querySelector("h2")).map((li) => [li.querySelector("h2")!.textContent, li.querySelector('[role="status"]')!.textContent, all('[role="article"], article', li).length]);

  it("has what's new in each conversation, and leads to where it begins", async () => {
    await show(screen());
    expect(shown()).toEqual([
      ["Sam Reyes", "1 new message", 1],
      ["#bellhaven", "2 new messages", 2],
    ]);
    expect(all("h2 a").map((a) => a.getAttribute("href"))).toEqual(["/messages/d1?new=m3", "/messages/c1?new=m1"]);
  });

  it("can be summed up where that's on, which marks nothing read, and stays once it's all been read", async () => {
    await show(screen());
    expect(button("Catch me up")).toBeUndefined();
    const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ status: "nothing", leftOut: { direct: 1, declined: 0, further: false } }));
    vi.stubGlobal("fetch", asked);
    await show(screen({ catchUp: true }));
    await click(button("Catch me up"));
    expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual({ at: null });
    expect(document.body.textContent).toContain("A direct message has something new too.");
    expect(server.readConversation).not.toHaveBeenCalled();
    await show(screen({ catchUp: true, places: [], messages: [] }));
    expect(button("Dismiss")).toBeDefined();
    await click(button("Dismiss"));
    expect(button("Catch me up")).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("marks one read where it stands, and takes it back to how far you were", async () => {
    await show(screen());
    await click(button("Mark as read: #bellhaven"));
    expect(server.readConversation).toHaveBeenCalledWith("c1", { message: "m2" });
    expect(live.reload).toHaveBeenCalledTimes(1);
    expect(shown()[1]).toEqual(["#bellhaven", "Marked as read", 0]);
    // The page read again leaves it out. It stays, so nothing moves under a pointer.
    await show(screen({ places: [data.places[0]!], messages: [data.messages[2]!] }));
    expect(shown().map(([where]) => where)).toEqual(["Sam Reyes", "#bellhaven"]);
    await click(button("Undo: #bellhaven"));
    expect(server.unreadEverything).toHaveBeenCalledWith({ places: [{ id: "c1", was: "m0" }], threads: [] });
    expect(shown()[1]).toEqual(["#bellhaven", "2 new messages", 2]);
  });

  it("says when it couldn't, and leaves it unread", async () => {
    server.readConversation.mockRejectedValueOnce(new Error("offline"));
    await show(screen());
    await click(button("Mark as read: Sam Reyes"));
    expect(shell.notify).toHaveBeenCalledWith("You're offline. Nothing was marked as read.", { tone: "danger" });
    expect(shown()[0]).toEqual(["Sam Reyes", "1 new message", 1]);
  });

  it("takes in what comes while it's open: in a conversation that's here, and then one that wasn't", async () => {
    await show(screen());
    arrive({ message: row("m4", "c1", 30), people: [] });
    expect(shown()[1]).toEqual(["#bellhaven", "3 new messages", 3]);
    // Yours is no news to you.
    arrive({ message: row("m5", "c1", 31, { authorId: "dana" }), people: [] });
    expect(shown()[1]![1]).toBe("3 new messages");
    await show(screen({ places: [...data.places, place("c2", "#random")], messages: [...data.messages, row("m6", "c2", 32)] }));
    expect(shown().at(-1)).toEqual(["#random", "1 new message", 1]);
  });

  it("has a message of your own that you marked it unread from, and not the ones you wrote after it", async () => {
    const own = [row("m1", "c1", 10, { authorId: "dana" }), row("m2", "c1", 12, { authorId: "dana" })];
    await show(screen({ places: [place("c1", "#bellhaven")], messages: own.slice(0, 1) }));
    expect(shown()).toEqual([["#bellhaven", "1 new message", 1]]);
    arrive({ message: own[1]!, people: [] });
    expect(shown()).toEqual([["#bellhaven", "1 new message", 1]]);
  });

  it("reads one as far as it's been shown, whatever came to it since", async () => {
    await show(screen());
    arrive({ message: row("m4", "c1", 30), people: [] });
    await click(button("Mark as read: #bellhaven"));
    expect(server.readConversation).toHaveBeenLastCalledWith("c1", { message: "m4" });
    router.bfcacheId = "another visit";
    await show(screen({ places: [place("c1", "#bellhaven", { unread: 1240, hasMore: true, newest: "m1240" })], messages: data.messages.slice(0, 2) }));
    await click(button("Mark as read: #bellhaven"));
    expect(server.readConversation).toHaveBeenLastCalledWith("c1", { message: "m1240" });
  });

  it("lets go of a conversation that isn't theirs to read anymore", async () => {
    await show(screen());
    close(["d1", "elsewhere"]);
    expect(shown()).toEqual([["#bellhaven", "2 new messages", 2]]);
    expect(document.querySelector('[data-message-id="m3"]')).toBeNull();
  });

  it("with more than it shows, counts them all and says where the rest is", async () => {
    await show(screen({ places: [place("c1", "#bellhaven", { unread: 1240, hasMore: true })], messages: data.messages.slice(0, 2), more: true }));
    expect(shown()).toEqual([["#bellhaven", "1240 new messages", 2]]);
    expect(all("a").find((a) => a.textContent === "See all 1,240 in #bellhaven")!.getAttribute("href")).toBe("/messages/c1?new=m1");
    expect(document.body.textContent).toContain("There’s more in other conversations.");
  });

  it("marks everything read; with nothing new it says so", async () => {
    await show(screen());
    await click(button("Mark all as read"));
    expect(server.readEverything).toHaveBeenCalledExactlyOnceWith(now);
    expect(shell.notify).toHaveBeenCalledWith("Everything is marked as read", expect.objectContaining({ undo: expect.anything() }));
    router.bfcacheId = "another visit";
    await show(screen({ places: [], messages: [] }));
    expect(document.body.textContent).toContain("You’re up to date");
    expect(button("Mark all as read")).toBeUndefined();
  });
});

describe("Files", () => {
  const file = (n: number): FileThere => ({ id: `f${n}`, name: `brief-${n}.pdf`, mime: "application/pdf", size: 2048, width: null, height: null, messageId: `m${n}`, by: "Sam Reyes", at: `2026-12-${20 - n}T15:00:00Z`, channelId: "c1", where: n === 3 ? "You" : "#bellhaven" }) as FileThere;
  const names = () => all("li").map((li) => /brief-\d\.pdf/.exec(li.textContent!)?.[0]);

  it("shows the latest, then more after the last, and keeps those when it's read again", async () => {
    const initial: FilesPage = { files: [file(1), file(2)], more: true };
    await show(<FilesScreen initial={initial} timeZone={zone} now={now} />);
    server.moreFiles.mockResolvedValueOnce({ ok: false, error: "More files weren't loaded." });
    await click(button("Show more"));
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("More files weren't loaded.");
    server.moreFiles.mockResolvedValueOnce({ ok: true, data: { files: [file(3)], more: false } });
    await click(button("Show more"));
    expect(server.moreFiles).toHaveBeenLastCalledWith(file(2));
    expect(names()).toEqual(["brief-1.pdf", "brief-2.pdf", "brief-3.pdf"]);
    expect(all<HTMLAnchorElement>('a[href^="/messages/"]').map((a) => [a.getAttribute("href"), a.textContent!.replace(/^.*, /, "")]).at(-1)).toEqual(["/messages/c1?m=m3", "in your own messages"]);
    await show(<FilesScreen initial={{ files: [file(0), file(1), file(2)], more: true }} timeZone={zone} now={now} />);
    expect(names()).toEqual(["brief-0.pdf", "brief-1.pdf", "brief-2.pdf", "brief-3.pdf"]);
    expect(button("Show more")).toBeUndefined();
    // Come back to, it's as far as it was, without the one that's been deleted since.
    await show(null);
    await show(<FilesScreen initial={{ files: [file(0), file(2)], more: true }} timeZone={zone} now={now} />);
    expect(names()).toEqual(["brief-0.pdf", "brief-2.pdf", "brief-3.pdf"]);
  });
});

describe("People", () => {
  const people: Colleague[] = [
    { id: "dana", name: "Dana Okafor", email: "dana@example.com", role: "Owner" },
    { id: "sam", name: "Sam Reyes", email: "sam@example.com", role: "Paralegal" },
    { id: "zoe", name: "Zoë Álvarez", email: null, role: "Attorney" },
  ];
  const rows = () => all("ul[aria-label=People] > li").map((li) => li.querySelector("p")!.textContent);

  it("finds them by name, email or role, and says who's paused", async () => {
    live.presence = { sam: { state: "active", emoji: "⚖️", text: "In court", clearsAt: "2026-12-22T22:00:00Z", pausedUntil: "2026-12-22T22:00:00Z" } };
    await show(<PeopleScreen people={people} me="dana" timeZone={zone} now={now} />);
    expect(rows()).toEqual(["Dana Okafor (you), activeOwner", "Sam Reyes, activeParalegal", "Zoë Álvarez, awayAttorney"]);
    expect(document.body.textContent).toContain("⚖️ In court, until today at 5:00 PM");
    expect(document.body.textContent).toContain("Notifications paused until 5:00 PM");
    const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;
    await type(search, "zoe alv");
    expect(rows()).toEqual(["Zoë Álvarez, awayAttorney"]);
    await type(search, "paralegal");
    expect(rows()).toEqual(["Sam Reyes, activeParalegal"]);
    await type(search, "nobody");
    expect(document.body.textContent).toContain("No one matches “nobody”.");
  });

  it("opens the conversation with someone, or your own notes", async () => {
    await show(<PeopleScreen people={people} me="dana" timeZone={zone} now={now} />);
    await click(button("Message Sam Reyes"));
    expect(server.openDirect).toHaveBeenLastCalledWith(["sam"]);
    expect(router.push).toHaveBeenCalledWith("/messages/d9");
    server.openDirect.mockResolvedValueOnce({ ok: false, error: "They've left the firm." });
    await click(button("Write a note to yourself"));
    expect(server.openDirect).toHaveBeenLastCalledWith([]);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("They've left the firm.");
  });
});
