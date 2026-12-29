// @vitest-environment jsdom
import { composeMessage, statusClearsAt, type ActivityItem, type MessageRow } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { LaterItem } from "@/server/messages/later";
import type { FollowedThread } from "@/server/messages/threads";
import type { PostBody } from "@/server/messages/write";
import type { LiveMessage, PersonState } from "./live";

const done = { ok: true, data: null };
const threads = {
  readThread: vi.fn(async () => {}),
  followThread: vi.fn(async () => done),
  markUnread: vi.fn(async () => done),
  earlierReplies: vi.fn(),
  moreThreads: vi.fn(),
  composerFor: vi.fn(async () => ({ ok: true, data: { people: [], draft: null } })),
  seeActivity: vi.fn(async () => done),
  saveForLater: vi.fn(),
  remindMe: vi.fn(async () => done),
};
vi.mock("@/server/messages/thread-actions", () => threads);
const colleagues = { openDirect: vi.fn(), setStatus: vi.fn(async () => done), setAway: vi.fn(async () => done), person: vi.fn() };
vi.mock("@/server/messages/people-actions", () => colleagues);
const posting = { placesOf: vi.fn(), unscheduleMessage: vi.fn(), editMessage: vi.fn(), deleteMessage: vi.fn(), react: vi.fn(), pin: vi.fn(), setTyping: vi.fn(async () => {}), saveDraft: vi.fn(async () => {}), recordPreviews: vi.fn(async () => []) };
vi.mock("@/server/messages/actions", () => posting);
const sidebar = { pauseNotifications: vi.fn(async () => done) };
vi.mock("@/server/messages/sidebar-actions", () => sidebar);
vi.mock("@/server/messages/task-actions", () => ({}));
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({}));
const router = { refresh: vi.fn(), push: vi.fn(), bfcacheId: "1" };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/messages/activity" }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
const shell = { openRecord: vi.fn(), notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
vi.mock("@/lib/scroll-within", () => ({ scrollWithin: vi.fn() }));

let arrive: (m: LiveMessage) => void;
/** The stream says these aren't theirs to read anymore. */
let close: (channels: string[]) => void;
const live = {
  typing: { channel: "", people: [] },
  presence: {} as Record<string, PersonState>,
  here: "active" as PersonState["state"],
  reload: vi.fn(),
  follow: (_: string, __: unknown, onMessage: typeof arrive, onClosed: typeof close) => {
    arrive = (m) => act(() => onMessage(m));
    close = (channels) => act(() => onClosed(channels));
    return () => {};
  },
};
vi.mock("./live", () => ({ useLive: () => live, typingLine: () => null }));

const { ActivityScreen } = await import("./activity-screen");
const { AskProvider } = await import("./ask");
const { DirectScreen } = await import("./direct-screen");
const { DraftsScreen } = await import("./drafts-screen");
const { LaterScreen } = await import("./later-screen");
const { MessagesRail } = await import("./messages-rail");
const { NewMessage } = await import("./new-message");
const { ThreadsScreen } = await import("./threads-screen");

/** What's being watched for being on screen, and a way to say that it is. */
let watched: { el: Element; tell: (on: boolean) => void }[] = [];
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.IntersectionObserver = class {
    constructor(private readonly told: IntersectionObserverCallback) {}
    observe(el: Element) {
      watched.push({ el, tell: (on) => this.told([{ isIntersecting: on } as IntersectionObserverEntry], this as unknown as IntersectionObserver) });
    }
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollTo ??= () => {};
});

const zone = "America/New_York";
const now = "2026-12-22T16:00:00.000Z";
const people = [
  { id: "dana", name: "Dana Okafor" },
  { id: "sam", name: "Sam Reyes" },
  { id: "priya", name: "Priya Natarajan" },
];
const row = (id: string, text: string, minute: number, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: "sam",
  authorKind: "member",
  kind: "message",
  body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  bodyText: text,
  clientMsgId: null,
  createdAt: `2026-12-22T15:${String(minute).padStart(2, "0")}:00.000Z`,
  editedAt: null,
  deletedAt: null,
  reactions: [],
  pinned: false,
  files: [],
  ...extra,
});

let root: Root;
const show = (view: React.ReactNode) => act(async () => root.render(<TooltipProvider>{view}</TooltipProvider>));
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const tab = (name: string) =>
  act(async () => void [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent!.startsWith(name))!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
const type = (field: Element, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (key: string, on: Element = document.activeElement!) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const text = () => document.body.textContent;
/** A closed dialog gives the keyboard back a moment later. */
const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const listed = () => [...document.querySelectorAll('[role="tabpanel"] li')].map((li) => li.textContent);

/** A page opened afresh. */
let visits = 0;
const visit = () => void (router.bfcacheId = String(++visits));
/** The browser is at another step of its history. The router has let go of the page that was at this one. */
const step = (key: string) => {
  visit();
  (window as { navigation?: unknown }).navigation = { currentEntry: { key } };
};

beforeEach(() => {
  visit();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  localStorage.clear();
  watched = [];
  live.presence = {};
  live.here = "active";
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  delete (window as { navigation?: unknown }).navigation;
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("Threads", () => {
  const followed = (rootId: string, where: string, lastReplyAt: string, extra: Partial<FollowedThread> = {}): FollowedThread => ({
    rootId,
    channelId: "c",
    where,
    kind: "matter",
    memberCount: 3,
    canPost: true, onlyView: null,
    onHold: false,
    matterId: null,
    lastReplyAt,
    hasOlder: false,
    following: true,
    readAt: null,
    draft: null,
    ...extra,
  });
  const terms = [row("a", "the terms", 1, { replyCount: 1 }), row("a1", "Is 2.3 new?", 2, { threadParentId: "a" })];
  const lunch = [row("b", "lunch?", 3, { replyCount: 1 }), row("b1", "At noon.", 40, { threadParentId: "b" })];
  const screen = (list: FollowedThread[], messages: MessageRow[], hasMore = false) => (
    <ThreadsScreen threads={list} messages={messages} authors={people} asOf="2026-12-22T15:30:00.000Z" hasMore={hasMore} me={people[0]!} canModerate={false} timeZone={zone} now={now} />
  );
  const cards = () => [...document.querySelectorAll("h2")].map((h) => h.textContent);

  it("reads a thread once its end has been on screen", async () => {
    await show(screen([followed("a", "#bell", terms[1]!.createdAt)], terms));
    expect(text()).toContain("Is 2.3 new?");
    expect(threads.readThread).not.toHaveBeenCalled();
    await act(async () => watched.at(-1)!.tell(true));
    expect(threads.readThread).toHaveBeenLastCalledWith("a1");
    arrive({ message: row("a2", "Yes.", 5, { threadParentId: "a" }), people });
    expect(threads.readThread).toHaveBeenLastCalledWith("a2");
  });

  it("keeps its order while you're here, and says when another thread has news", async () => {
    const a = followed("a", "#bell", terms[1]!.createdAt);
    await show(screen([a], terms));
    await show(screen([followed("b", "#firm", lunch[1]!.createdAt), a], [...terms, ...lunch]));
    expect(cards()).toEqual(["#bell"]);
    await click(button("1 more thread has new replies"));
    expect(cards()).toEqual(["#firm", "#bell"]);
    expect(text()).toContain("At noon.");
  });

  it("asks Spector from a reply, and never posts what it's asked", async () => {
    const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ reading: { status: "answered", points: [{ text: "2.3 is new.", from: [], unsure: [] }], dropped: 0, since: null }, read: { from: null, to: now }, share: true, filed: false, notRead: [] }));
    const was = globalThis.fetch;
    globalThis.fetch = asked as unknown as typeof fetch;
    const question = async () => {
      await type(document.querySelector("textarea")!, "@Spector is 2.3 new?");
      await press("Enter", document.querySelector("textarea")!);
      await settled();
    };
    try {
      // Before it's known whether Spector can be asked here, and after.
      let known: (data: unknown) => void = () => {};
      threads.composerFor.mockImplementationOnce(() => new Promise((yes) => (known = yes)) as never);
      await show(screen([followed("a", "#bell", terms[1]!.createdAt)], terms));
      await click(button("Reply to the thread in #bell"));
      await question();
      await act(async () => known({ ok: true, data: { people: [], draft: null, spector: true } }));
      await question();
      expect(asked.mock.calls.map(([url, init]) => [url, JSON.parse(init.body as string)])).toMatchObject(Array(2).fill(["/api/messages/c/spector", { kind: "question", thread: "a", question: "is 2.3 new?" }]));
      expect(text()).toContain("2.3 is new.");
      expect(text()).toContain("Only you can see this");
      expect(button("Share in the thread")).toBeTruthy();
    } finally {
      globalThis.fetch = was;
    }
  });

  it("lets go of the threads of a conversation that isn't theirs to read anymore", async () => {
    await show(screen([followed("b", "#firm", lunch[1]!.createdAt, { channelId: "c2" }), followed("a", "#bell", terms[1]!.createdAt)], [...terms, ...lunch.map((m) => ({ ...m, channelId: "c2" }))]));
    expect(cards()).toEqual(["#firm", "#bell"]);
    close(["c2"]);
    expect(cards()).toEqual(["#bell"]);
    expect(text()).not.toContain("At noon.");
  });

  it("shows more of them, and says when it can't", async () => {
    threads.moreThreads.mockRejectedValueOnce(new Error("offline"));
    await show(screen([followed("b", "#firm", lunch[1]!.createdAt)], lunch, true));
    await click(button("Show more threads"));
    expect(text()).toContain("You're offline. More threads weren't loaded.");
    threads.moreThreads.mockResolvedValue({ ok: true, data: { threads: [followed("a", "#bell", terms[1]!.createdAt)], messages: terms, authors: people, asOf: now, hasMore: false } });
    await click(button("Show more threads"));
    expect(threads.moreThreads).toHaveBeenLastCalledWith(lunch[1]!.createdAt);
    expect(cards()).toEqual(["#firm", "#bell"]);
    expect(button("Show more threads")).toBeUndefined();
  });

  it("answers a thread from its card", async () => {
    const posted: PostBody[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const m = JSON.parse(init.body as string) as PostBody;
      posted.push(m);
      return { status: 200, json: async () => ({ ok: true, data: row("a2", "Yes.", 50, { threadParentId: "a", authorId: "dana", clientMsgId: m.clientMsgId }) }) };
    });
    await show(screen([followed("a", "#bell", terms[1]!.createdAt)], terms));
    expect(document.querySelector("textarea")).toBeNull();
    await click(button("Reply to the thread in #bell"));
    const field = document.querySelector("textarea")!;
    expect(document.activeElement).toBe(field);
    await type(field, "Yes.");
    await press("Enter", field);
    expect(posted).toEqual([expect.objectContaining({ channel: "c", typed: { text: "Yes.", mentions: [] }, reply: { to: "a", alsoInChannel: false } })]);
    expect(document.querySelector('[role="log"]')!.textContent).toContain("Yes.");
    vi.unstubAllGlobals();
  });
});

describe("Activity", () => {
  const item = (kind: ActivityItem["kind"], id: string, minute: number, extra: Partial<ActivityItem> = {}): ActivityItem => ({
    kind,
    at: row(id, "", minute).createdAt,
    unread: false,
    message: row(id, `words of ${id}`, minute),
    where: "#bell",
    who: ["sam"],
    ...extra,
  });
  const screen = (items: ActivityItem[]) => <ActivityScreen items={items} authors={people} me="dana" timeZone={zone} now={now} />;

  it("is read by looking, and keeps what was new marked until you leave", async () => {
    const mention = item("mention", "m1", 5, { unread: true });
    const reaction = item("reaction", "m2", 4, { emoji: ["👍"] });
    await show(screen([mention, reaction]));
    expect(threads.seeActivity).toHaveBeenCalledTimes(1);
    expect(listed()[0]).toContain("New: Sam Reyes mentioned you in #bell");
    // The page reads it again, and it isn't unread anymore.
    await show(screen([{ ...mention, unread: false }, reaction]));
    expect(threads.seeActivity).toHaveBeenCalledTimes(1);
    expect(listed()[0]).toContain("New: ");
    await click(document.querySelector('[role="switch"]')!);
    expect(listed()).toHaveLength(1);
    // Something newer comes: that's new too.
    await show(screen([item("thread", "m3", 6, { unread: true }), { ...mention, unread: false }, reaction]));
    expect(threads.seeActivity).toHaveBeenCalledTimes(2);
    expect(listed()).toHaveLength(2);
  });

  it("isn't read while the tab is out of sight", async () => {
    const sight = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await show(screen([item("mention", "m1", 5, { unread: true })]));
    expect(threads.seeActivity).not.toHaveBeenCalled();
    sight.mockReturnValue("visible");
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(threads.seeActivity).toHaveBeenCalledTimes(1);
    sight.mockRestore();
  });

  it("lists each kind alone, and leads to the message", async () => {
    await show(screen([item("mention", "m1", 5), item("reminder", "m2", 4, { who: [] })]));
    await tab("Reminders");
    expect(listed()).toHaveLength(1);
    expect(listed()[0]).toContain("words of m2");
    expect(document.querySelector('[role="tabpanel"] a')!.getAttribute("href")).toBe("/messages/c?m=m2");
    await tab("Reactions");
    expect(text()).toContain("No reactions to your messages yet.");
  });

  it("is as it was left when Back leads to it, and starts over on a fresh visit", async () => {
    const items = [item("mention", "m1", 5, { unread: true }), item("mention", "m2", 4), item("reaction", "m3", 3, { emoji: ["👍"] })];
    const read = items.map((i) => ({ ...i, unread: false }));
    const chosen = () => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent;
    const list = () => document.querySelector<HTMLElement>('[role="tabpanel"] ul')!;
    step("activity");
    await show(screen(items));
    await tab("Mentions");
    await click(document.querySelector('[role="switch"]')!);
    list().scrollTop = 40;
    await act(async () => void list().dispatchEvent(new Event("scroll")));
    step("message");
    await show(<p>The message, which reading marked as read</p>);
    step("activity");
    await show(screen(read));
    expect(chosen()).toBe("Mentions");
    // What was new when it was left still is, or there'd be nothing to go on with.
    expect(listed()).toHaveLength(1);
    expect(listed()[0]).toContain("words of m1");
    expect(list().scrollTop).toBe(40);
    step("later");
    await show(<p>Another view</p>);
    step("afresh");
    await show(screen(read));
    expect(chosen()).toBe("All");
    expect(listed()).toHaveLength(3);
    expect(list().scrollTop).toBe(0);
  });
});

describe("Later", () => {
  const saved = (id: string, extra: Partial<LaterItem> = {}): LaterItem => ({ message: row(id, `words of ${id}`, 5), where: "#bell", state: "in_progress", remindAt: null, ...extra });
  const screen = (items: LaterItem[]) => <LaterScreen items={items} authors={people} timeZone={zone} now={now} />;

  it("moves a message at once, and back when that's refused", async () => {
    let settle!: (r: unknown) => void;
    threads.saveForLater.mockReturnValue(new Promise((r) => (settle = r)));
    await show(screen([saved("m1"), saved("m2")]));
    await click(button("Mark complete", document.querySelectorAll("li")[0]!));
    expect(threads.saveForLater).toHaveBeenCalledWith("m1", "completed");
    expect(listed()).toHaveLength(1);
    await act(async () => settle({ ok: false, error: "That message isn't there anymore." }));
    expect(listed()).toHaveLength(2);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("That message isn't there anymore.");
  });

  it("shows what was moved where it went, before and after the page has it", async () => {
    threads.saveForLater.mockResolvedValue(done);
    await show(screen([saved("m1", { remindAt: "2026-12-23T14:00:00.000Z" })]));
    expect(listed()[0]).toContain("Reminder tomorrow at 9:00 AM");
    await click(button("Archive"));
    await tab("Archived");
    expect(listed()).toHaveLength(1);
    // A reminder goes with the work it was for.
    expect(listed()[0]).not.toContain("Reminder");
    await show(screen([saved("m1", { state: "archived" })]));
    expect(listed()).toHaveLength(1);
    await click(button("Remove from Later"));
    expect(threads.saveForLater).toHaveBeenLastCalledWith("m1", null);
    expect(text()).toContain("Nothing is archived.");
  });

  it("says a reminder is due as soon as the page does, not when the minute turns", async () => {
    // It was due at 20 seconds past, and the page was read at half past. This device's clock still shows the minute.
    const at = (s: number) => `${now.slice(0, 17)}${String(s).padStart(2, "0")}.000Z`;
    const read = (loadedAt: string) => <LaterScreen items={[saved("m1", { remindAt: at(20) })]} authors={people} timeZone={zone} now={loadedAt} />;
    await show(read(at(0)));
    expect(listed()[0]).toContain("Reminder today at");
    await show(read(at(30)));
    expect(listed()[0]).toContain("Due");
  });

  it("sets and drops a reminder from the row", async () => {
    await show(screen([saved("m1")]));
    await click(button("Remind me"));
    await click([...document.querySelectorAll('[role="dialog"] li button')].find((b) => b.textContent!.startsWith("In 1 hour"))!);
    const at = (threads.remindMe.mock.calls as unknown as [string, string][])[0]![1];
    expect(Date.parse(at) - Date.now()).toBeGreaterThan(55 * 60_000);
    expect(listed()[0]).toContain("Reminder ");
    await click(button("Change reminder"));
    await click(button("Remove reminder"));
    expect(threads.remindMe).toHaveBeenLastCalledWith("m1", null);
    expect(listed()[0]).not.toContain("Reminder ");
  });
});

describe("Drafts & sent", () => {
  const outgoing = (id: string, where: string, words: string) => ({ id, channelId: "c", threadId: null, where, text: words, at: "2026-12-22T14:00:00.000Z", failure: null });
  const screen = (me: string) => <DraftsScreen me={me} drafts={[outgoing("d1", "#bell", "half a thought")]} scheduled={[]} sent={[]} timeZone={zone} now={now} />;
  /** What this browser keeps for someone, as an earlier page left it. Each test needs its own person: the pages before are still open. */
  const left = (me: string, id: string, words: string, extra: Partial<MessageRow>, error?: string) =>
    localStorage.setItem(`spector-messages:${me}:unsent/${id}`, JSON.stringify({ row: { ...row(`pending-${id}`, words, 30), authorId: me, clientMsgId: id, ...extra }, error }));

  it("lists what wasn't sent, why, and lets its author send it again or delete it", async () => {
    left("dana-1", "one", "Please hold the filing", {}, "It waited here for more than a day, so read it over first.");
    left("dana-1", "two", "First line\nand a second", { channelId: "walled" }, "That conversation isn't open to you.");
    posting.placesOf.mockResolvedValue({ ok: true, data: { c: "#bell" } });
    const sent: PostBody[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string) as PostBody);
      return new Response(JSON.stringify({ ok: true, data: row("m9", "Please hold the filing", 30, { clientMsgId: "one" }) }));
    });
    await show(screen("dana-1"));
    expect(posting.placesOf).toHaveBeenCalledWith(["c", "walled"]);
    expect(document.querySelector('[role="tab"]')!.textContent).toBe("Drafts3");
    const [closed, open, draft] = [...document.querySelectorAll('[role="tabpanel"] li')];
    // It can't be opened, so all of it can be read, and copied, here.
    expect(closed!.textContent).toContain("A conversation no longer open to youFirst line\nand a secondNot sent: That conversation isn't open to you.");
    expect(closed!.querySelector("a")).toBeNull();
    expect(open!.textContent).toContain("#bellPlease hold the filingNot sent: It waited here for more than a day, so read it over first.");
    expect(open!.querySelector("a")!.getAttribute("href")).toBe("/messages/c");
    expect(draft!.textContent).toContain("half a thought");
    expect(button("Retry message to #bell", draft!)).toBeUndefined();

    await click(button("Retry message to #bell"));
    await settled();
    expect(sent.map((m) => [m.clientMsgId, m.typed.text])).toEqual([["one", "Please hold the filing"]]);
    expect(listed()).toHaveLength(2);
    // The list has the keyboard: the button that had it is gone.
    expect(document.activeElement).toBe(document.querySelector('[role="tabpanel"] ul'));
    await click(button("Delete message to A conversation no longer open to you"));
    expect(listed()).toHaveLength(1);
    expect(posting.unscheduleMessage).not.toHaveBeenCalled();
    expect(posting.saveDraft).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("names the records in what wasn't sent, as its author does", async () => {
    const hale = { kind: "matter" as const, id: "5eed3000-0000-4000-8000-000000000001", title: "Hale v. Ortiz" };
    left("dana-3", "four", "", { ...composeMessage({ text: "Notes on @Hale v. Ortiz", mentions: [{ ...hale, label: hale.title }] }), records: [hale] }, "Not now.");
    posting.placesOf.mockResolvedValue({ ok: true, data: { c: "#bell" } });
    await show(screen("dana-3"));
    expect(listed()[0]).toContain("Notes on Hale v. OrtizNot sent: Not now.");
  });

  it("lists what waits for a connection too, which goes by itself", async () => {
    left("dana-2", "three", "On my way", { threadParentId: "t" });
    posting.placesOf.mockRejectedValue(new Error("offline"));
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    await show(screen("dana-2"));
    expect(listed()[0]).toContain("On my wayWaiting to send");
    expect([...document.querySelectorAll("li")[0]!.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Delete"]);
    vi.unstubAllGlobals();
  });
});

describe("a new message", () => {
  const firm = [
    { id: "dana", label: "Dana Okafor", hint: "dana@marrow.example" },
    { id: "jose", label: "José Álvarez", hint: "jose@marrow.example" },
    { id: "sam", label: "Sam Reyes", hint: "sam@marrow.example" },
  ];
  const onClose = vi.fn();
  const open = () => show(<NewMessage people={firm} me="dana" onClose={onClose} />);
  const to = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  const offered = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);

  it("finds people however their names are typed, and opens a group from the keyboard", async () => {
    colleagues.openDirect.mockResolvedValue({ ok: true, data: "dm-1" });
    await open();
    expect(document.activeElement).toBe(to());
    await type(to(), "jose al");
    expect(offered()).toHaveLength(1);
    await press("Enter", to());
    await type(to(), "sam");
    await press("Enter", to());
    expect(colleagues.openDirect).not.toHaveBeenCalled();
    await press("Enter", to());
    expect(colleagues.openDirect).toHaveBeenCalledWith(["jose", "sam"]);
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/messages/dm-1");
    // The sidebar lists it.
    expect(router.refresh).toHaveBeenCalled();
  });

  it("to yourself is to nobody else", async () => {
    colleagues.openDirect.mockResolvedValue({ ok: true, data: "dm-me" });
    await open();
    await type(to(), "dana");
    await press("Enter", to());
    expect(offered()).toEqual([]);
    expect(text()).toContain("Only you will see it.");
    await press("Enter", to());
    expect(colleagues.openDirect).toHaveBeenCalledWith([]);
  });

  it("lets go of the last name with Backspace, and says why it didn't open", async () => {
    colleagues.openDirect.mockRejectedValue(new Error("offline"));
    await open();
    for (const name of ["jose", "sam"]) {
      await type(to(), name);
      await press("Enter", to());
    }
    await press("Backspace", to());
    expect(button("Remove Sam Reyes")).toBeUndefined();
    await click(button("Open conversation"));
    expect(colleagues.openDirect).toHaveBeenCalledWith(["jose"]);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("You're offline. The conversation wasn't opened.");
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("direct messages", () => {
  it("say who spoke last, and are found by name", async () => {
    const rows = [
      { id: "d1", label: "José Álvarez", peerId: "jose", at: "2026-12-22T15:00:00.000Z", unread: 2, last: { authorId: "jose", text: "On my way", files: 0 } },
      { id: "d2", label: "Sam Reyes, Priya Natarajan", peerId: null, at: "2026-12-21T15:00:00.000Z", unread: 0, last: { authorId: "priya", text: "", files: 1 } },
    ];
    await show(<DirectScreen rows={rows as React.ComponentProps<typeof DirectScreen>["rows"]} people={people.map((p) => ({ id: p.id, label: p.name, hint: null }))} me="dana" timeZone={zone} now={now} />);
    const found = () => [...document.querySelectorAll("li")].map((li) => li.textContent);
    expect(found()[0]).toContain("2 unread");
    expect(found()[1]).toContain("Priya: A file");
    await type(document.querySelector('[aria-label="Find a direct message"]')!, "alvarez");
    expect(found()).toHaveLength(1);
    await type(document.querySelector('[aria-label="Find a direct message"]')!, "nobody");
    expect(text()).toContain("No one by that name.");
  });
});

describe("the rail", () => {
  const rail = (counts = {}) => (
    <AskProvider>
      <MessagesRail me={people[0]!} counts={{ threads: 0, activity: 0, more: false, due: 0, dms: 0, ...counts }} timeZone={zone} now={now} />
    </AskProvider>
  );
  const you = () => document.querySelector<HTMLElement>('button[aria-label^="You: "]')!;
  const menu = async (item: string) => {
    await press("Enter", you());
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === item)!);
  };

  it("says what waits where, and which view this is", async () => {
    await show(rail({ dms: 2, more: true, due: 120 }));
    expect([...document.querySelectorAll("nav a")].map((a) => a.textContent)).toEqual(["Home", "Home", "2DMs, 2 new", "Activity, something new", "99+Later, 120 new"]);
    expect(document.querySelector('[aria-current="page"]')!.getAttribute("href")).toBe("/messages/activity");
  });

  it("shows you as here before anyone is told, and away when you say so", async () => {
    await show(rail());
    expect(you().getAttribute("aria-label")).toBe("You: active");
    await menu("Set yourself as away");
    expect(colleagues.setAway).toHaveBeenCalledWith(true);
    live.presence = { dana: { state: "active", away: true } };
    await show(rail());
    expect(you().getAttribute("aria-label")).toBe("You: away");
    colleagues.setAway.mockRejectedValueOnce(new Error("offline"));
    await menu("Set yourself as active");
    expect(shell.notify).toHaveBeenCalledWith("You're offline. Nothing changed.", { tone: "danger" });
  });

  it("sets a usual status with the time it clears, or your own words", async () => {
    await show(rail());
    await menu("Set a status");
    await click([...document.querySelectorAll('[role="dialog"] li button')].find((b) => b.textContent!.includes("Out sick"))!);
    await click(button("Save"));
    expect(colleagues.setStatus).toHaveBeenLastCalledWith({ emoji: "🤒", text: "Out sick", clearsAt: statusClearsAt("today", new Date(), zone) });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await settled();
    expect(document.activeElement).toBe(you());

    await menu("Set a status");
    const words = document.querySelector('[role="dialog"] input')!;
    await type(words, "At the clerk's office");
    await press("Enter", words);
    expect(colleagues.setStatus).toHaveBeenLastCalledWith({ emoji: "💬", text: "At the clerk's office", clearsAt: null });
  });

  it("clears a status", async () => {
    live.presence = { dana: { state: "active", emoji: "🏛️", text: "In court", clearsAt: null } };
    await show(rail());
    expect(you().getAttribute("aria-label")).toBe("You: active, 🏛️ In court");
    await menu("Clear status");
    expect(colleagues.setStatus).toHaveBeenCalledWith({ emoji: "", text: "", clearsAt: null });
  });
});
