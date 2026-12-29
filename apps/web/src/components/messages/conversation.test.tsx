// @vitest-environment jsdom
import { composeMessage, type MessageRow } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";
import type { Unread } from "@/server/messages/history";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { ThreadPage } from "@/server/messages/threads";
import type { PostBody, Sent } from "@/server/messages/write";
import type { LiveMessage } from "./live";

const done = { ok: true, data: null };
const server = {
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  react: vi.fn(),
  pin: vi.fn(),
  markRead: vi.fn(async () => done),
  rememberChannel: vi.fn(async () => {}),
  setTyping: vi.fn(async () => {}),
  saveDraft: vi.fn(async () => {}),
  recordPreviews: vi.fn(async () => []),
  scheduleMessage: vi.fn(),
  startUploads: vi.fn(async () => ({ ok: false, error: "Not now." })),
  discardUploads: vi.fn(async () => {}),
  olderMessages: vi.fn(),
  setTopic: vi.fn(),
  channelFiles: vi.fn(async () => ({ ok: true, data: [] })),
  channelPins: vi.fn(),
};
vi.mock("@/server/messages/actions", () => server);
/** /api/messages/post: what's sent there, and what it answers. */
const posting = vi.fn<(m: PostBody) => Sent | Promise<Sent>>();
const threads = {
  openThread: vi.fn(),
  composerFor: vi.fn(),
  earlierReplies: vi.fn(),
  readThread: vi.fn(async () => {}),
  followThread: vi.fn(async () => done),
  markUnread: vi.fn(async () => done),
  saveForLater: vi.fn(),
  remindMe: vi.fn(),
};
vi.mock("@/server/messages/thread-actions", () => threads);
vi.mock("@/server/messages/people-actions", () => ({ person: vi.fn(async () => ({ ok: false, error: "Not now." })), openDirect: vi.fn() }));
const tasks = { loadTaskOptions: vi.fn(), makeTask: vi.fn(), linkTask: vi.fn(), shareTask: vi.fn() };
vi.mock("@/server/messages/task-actions", () => tasks);
const records = { loadVersions: vi.fn(), loadMatterRecords: vi.fn(), placeHold: vi.fn(), releaseHold: vi.fn() };
vi.mock("@/server/messages/records-actions", () => records);
const channels = { joinChannel: vi.fn(), leaveChannel: vi.fn(), addPeople: vi.fn(), removePerson: vi.fn(), setManager: vi.fn(), renameChannel: vi.fn(), describeChannel: vi.fn(), makePrivate: vi.fn(), archiveChannel: vi.fn(), createChannel: vi.fn(), listChannels: vi.fn(), peopleIn: vi.fn() };
vi.mock("@/server/messages/channel-actions", () => channels);
vi.mock("@/server/messages/sidebar-actions", () => ({ setNotify: vi.fn(), setMuted: vi.fn(), placeConversation: vi.fn(), saveSection: vi.fn() }));
const setTaskDone = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({ setTaskDone }));
const router = { refresh: vi.fn(), push: vi.fn(), bfcacheId: "1" };
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => ({ channel: "c" }), usePathname: () => "/messages/c" }));
vi.mock("next/link", () => ({ default: ({ onClick, prefetch: _, ...p }: React.ComponentProps<"a"> & { prefetch?: boolean }) => <a {...p} onClick={(e) => (e.preventDefault(), onClick?.(e))} /> }));
const shell = { openRecord: vi.fn(), closePreview: vi.fn(), preview: { open: false }, notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const scrollWithin = vi.fn();
vi.mock("@/lib/scroll-within", () => ({ scrollWithin }));

/** The live stream: hands the conversation on screen a message. */
let arrive: (m: LiveMessage) => void;
const live = {
  typing: { channel: "", people: [] },
  presence: {},
  reload: vi.fn(),
  follow: (_: string, __: unknown, onMessage: typeof arrive) => {
    arrive = (m) => act(() => onMessage(m));
    return () => {};
  },
};
vi.mock("./live", () => ({ useLive: () => live, typingLine: () => null }));

const { ChannelScreen } = await import("./channel-screen");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const observer = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  globalThis.ResizeObserver ??= observer;
  globalThis.IntersectionObserver ??= observer as unknown as typeof IntersectionObserver;
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollTo ??= () => {};
});

const row = (id: string, text: string, extra: Partial<MessageRow> = {}): MessageRow => ({
  id,
  channelId: "c",
  authorId: "sam",
  authorKind: "member",
  kind: "message",
  body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
  bodyText: text,
  clientMsgId: null,
  createdAt: `2026-12-22T15:0${id.slice(1)}:00.000Z`,
  editedAt: null,
  deletedAt: null,
  reactions: [],
  pinned: false,
  files: [],
  ...extra,
});
const people = [
  { id: "dana", name: "Dana Okafor" },
  { id: "sam", name: "Sam Reyes" },
];
const usual: MessagePrefs = { notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true };
interface Opening extends Partial<ChannelView> {
  canModerate?: boolean;
  unread?: Unread | null;
  start?: string | null;
  prefs?: Partial<MessagePrefs>;
  hasOlder?: boolean;
  catchUp?: boolean;
  spector?: boolean;
}
let root: Root;
const show = (messages: MessageRow[], target: string | null = null, thread: ThreadPage | null = null, { canModerate = false, unread = null, start = null, prefs, hasOlder = false, catchUp = false, spector = false, ...channel }: Opening = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <ChannelScreen
          channel={
            {
              ...{ id: "c", kind: "matter", title: "#bell-dispute", members: [], memberCount: 2, canPost: true, record: null, topic: null, lastReadMessageId: messages.at(-1)!.id },
              ...{ createdAt: "2026-12-01T12:00:00Z", hold: null, limit: null, joined: true, manages: false, mine: { notify: null, muted: false, sectionId: null } },
              ...channel,
            } as unknown as ChannelView
          }
          initial={{ messages, authors: people, asOf: "2026-12-22T16:00:00.000Z", hasOlder }}
          composer={{ people: [], draft: null, catchUp, spector }}
          opened={{ message: target ? { id: target, at: target } : null, start, thread }}
          unread={unread}
          me={people[0]!}
          canModerate={canModerate}
          prefs={{ ...usual, ...prefs }}
          sections={[]}
          timeZone="America/New_York"
          now="2026-12-22T16:00:00.000Z"
        />
      </TooltipProvider>,
    ),
  );
const message = (id: string) => document.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const button = (name: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const click = (el: HTMLElement) => act(async () => el.click());
const menu = (id: string) => act(async () => void button("More actions", message(id)).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
/** Opens a message's menu and chooses from it. */
const choose = async (item: string, id: string) => {
  await menu(id);
  await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === item)!);
};
const tab = (name: string) =>
  act(async () => {
    [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === name)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  });
const selected = () => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent;
/** Dropped on the page, as a file from the desktop is. */
const drop = async (name: string) => {
  const e = Object.assign(new Event("drop", { bubbles: true, cancelable: true }), { dataTransfer: { types: ["Files"], files: [new File(["x"], name, { type: "application/pdf" })] } });
  await act(async () => void document.body.dispatchEvent(e));
  return e.defaultPrevented;
};
const field = (within: ParentNode) => within.querySelector("textarea")!;
const type = (text: string, within: ParentNode) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(within), text);
    field(within).dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = (within: ParentNode) => act(async () => void field(within).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
/** Types in a composer and presses Enter. */
const post = async (text: string, within: ParentNode) => {
  await type(text, within);
  await enter(within);
};
/** The messages in a list, as they're read: the New line among them. */
const listed = (within: ParentNode) => [...within.querySelector('[role="log"]')!.querySelectorAll('[data-message-id], [role="separator"][aria-label="New messages"]')].map((m) => m.getAttribute("data-message-id") ?? "New");
const promised = <T,>() => {
  let settle!: (v: T) => void;
  const promise = new Promise<T>((r) => (settle = r));
  return { promise, settle: (v: T) => act(async () => settle(v)) };
};

/** What an earlier page left unsent, as another of the browser's tabs would leave it. */
const left = (row: MessageRow, error?: string) => {
  localStorage.setItem(`spector-messages:dana:unsent/${row.clientMsgId}`, JSON.stringify({ row, error }));
  return act(async () => void window.dispatchEvent(new StorageEvent("storage", { key: null })));
};

beforeEach(() => {
  localStorage.clear();
  window.dispatchEvent(new StorageEvent("storage", { key: null }));
  vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
    const said = await posting(JSON.parse(init.body as string) as PostBody);
    return { status: 200, json: async () => said };
  });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("a change that's refused", () => {
  it("is undone alone: a message deleted meanwhile stays deleted", async () => {
    const answer = promised();
    server.react.mockReturnValue(answer.promise);
    await show([row("m1", "the old words")]);
    await click(button("React with ✅", message("m1")));
    expect(button("✅ 1, You", message("m1"))).toBeTruthy();
    arrive({ message: row("m1", "", { deletedAt: "2026-12-22T15:59:00.000Z", body: { type: "doc", content: [] } }), people: [] });
    await answer.settle({ ok: false, error: "That message isn't there anymore." });
    expect(message("m1").textContent).toContain("This message was deleted.");
    expect(message("m1").textContent).not.toContain("the old words");
  });

  it("leaves an edit and a colleague's reaction that came meanwhile", async () => {
    const answer = promised();
    server.react.mockReturnValue(answer.promise);
    await show([row("m1", "the old words")]);
    await click(button("React with ✅", message("m1")));
    arrive({ message: row("m1", "the new words", { editedAt: "2026-12-22T15:59:00.000Z", reactions: [{ emoji: "✅", users: ["sam", "dana"] }] }), people });
    await answer.settle({ ok: false, error: "You're offline." });
    expect(message("m1").textContent).toContain("the new words");
    expect(button("✅ 1, Sam Reyes", message("m1"))).toBeTruthy();
  });
});

describe("a message that wasn't sent", () => {
  it("goes again as it was typed, with the same people and the same id", async () => {
    const typed = { text: "*@Sam Reyes* see 2.3", mentions: [{ id: "sam", label: "Sam Reyes" }] };
    const { composeMessage } = await import("@spector/core/messages");
    const failed = row("m5", "", { ...composeMessage(typed), typed, id: "pending-k1", clientMsgId: "k1", authorId: "dana", pending: "failed", createdAt: "2026-12-22T15:05:00.000Z" });
    posting.mockResolvedValue({ ok: true, data: row("m5", "@Sam Reyes see 2.3", { clientMsgId: "k1", authorId: "dana" }) });
    await show([row("m1", "hello")]);
    await left(failed, "That conversation isn't open to you.");
    expect(message("pending-k1").textContent).toContain("Not sent: That conversation isn't open to you.");
    await click(button("Retry"));
    expect(posting).toHaveBeenCalledWith({ from: "dana", channel: "c", typed, clientMsgId: "k1", files: [], reply: null });
    expect(button("Retry")).toBeUndefined();
    expect(listed(document)).toEqual(["m1", "m5"]);
  });

  it("waits without a connection, where its author can delete it, and goes once there is one", async () => {
    const unreachable = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
    vi.stubGlobal("fetch", unreachable);
    await show([row("m1", "hello")]);
    await post("First.", document);
    await post("Second.", document);
    const mine = () => [...document.querySelectorAll('[data-message-id^="pending-"]')].map((m) => m.textContent);
    expect(mine()).toEqual([expect.stringContaining("Waiting to send"), expect.stringContaining("Waiting to send")]);
    expect(unreachable.mock.calls.length).toBeGreaterThan(0);

    await click(button("Delete", document.querySelector('[data-message-id^="pending-"]')!));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("It was never sent.");
    await click(button("Delete", document.querySelector('[role="dialog"]')!));
    expect(mine()).toEqual([expect.stringContaining("Second.")]);

    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      const { clientMsgId } = JSON.parse(init.body as string) as PostBody;
      return { status: 200, json: async () => ({ ok: true, data: row("m5", "Second.", { clientMsgId, authorId: "dana" }) }) };
    });
    // Never off the screen on its way from waiting to sent.
    const seen: boolean[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.textContent!.includes("Second.")));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await act(async () => void window.dispatchEvent(new Event("online")));
    watch.disconnect();
    expect(listed(document)).toEqual(["m1", "m5"]);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(false);
  });
});

describe("a reply that wasn't sent", () => {
  const failed = (k: string) => row("m5", "Please hold the filing", { id: `pending-${k}`, clientMsgId: k, authorId: "dana", pending: "failed", threadParentId: "old", typed: { text: "Please hold the filing", mentions: [] } });

  it("is in the conversation when its thread's first message is further back, until it's sent", async () => {
    await show([row("m1", "one"), row("m2", "two")]);
    await left(failed("k2"), "A file isn't ready to send.");
    expect(message("pending-k2").textContent).toContain("A file isn't ready to send.");
    posting.mockResolvedValue({ ok: true, data: row("m6", "Please hold the filing", { clientMsgId: "k2", authorId: "dana", threadParentId: "old" }) });
    await click(button("Retry"));
    expect(posting).toHaveBeenCalledWith(expect.objectContaining({ channel: "c", clientMsgId: "k2", reply: { to: "old", alsoInChannel: false } }));
    expect(listed(document)).toEqual(["m1", "m2"]);
  });

  it("is counted on its thread's first message when that's here", async () => {
    await show([row("m1", "one", { id: "old" }), row("m2", "two")]);
    await left(failed("k3"), "A file isn't ready to send.");
    expect(listed(document)).toEqual(["old", "m2"]);
    expect(message("old").textContent).toMatch(/not sent/i);
  });
});

describe("what's new", () => {
  /** What's said over the messages. */
  const banner = () => [...document.querySelectorAll('[role="status"]')].map((el) => el.textContent).find((t) => t?.includes("new message")) ?? null;
  const theirs = () => [row("m1", "one"), row("m2", "two"), row("m3", "three")];
  /** The list, scrolled up by whatever puts a message in view. */
  const scrolls = () => scrollWithin.mockImplementation((el: HTMLElement) => void (el.closest<HTMLElement>('[role="log"]')!.parentElement!.scrollTop = -300));
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T16:00:00Z") }));
  afterEach(() => {
    vi.useRealTimers();
    scrollWithin.mockReset();
  });

  it("is under the New line, and read by being on screen", async () => {
    await show(theirs(), null, null, { unread: { id: "m2", at: "2026-12-22T15:02:00Z", count: 2 }, lastReadMessageId: "m1" });
    expect(listed(document)).toEqual(["m1", "New", "m2", "m3"]);
    expect(server.markRead).toHaveBeenCalledWith("c", "m3");
    arrive({ message: row("m4", "four"), people });
    expect(listed(document)).toEqual(["m1", "New", "m2", "m3", "m4"]);
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m4");
  });

  it("can be summed up from the New line, once there's more than a few and it isn't a direct message", async () => {
    const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => Response.json({ status: "nothing", leftOut: { direct: 0, declined: 0, further: false } }));
    vi.stubGlobal("fetch", asked);
    const many = Array.from({ length: 7 }, (_, i) => row(`m${i + 1}`, `note ${i + 1}`));
    const from = (id: string) => ({ unread: { id, at: "2026-12-22T15:02:00Z", count: 6 }, lastReadMessageId: "m1", catchUp: true });
    await show(many, null, null, from("m2"));
    await click(button("Catch me up"));
    expect(asked.mock.calls[0]![0]).toBe("/api/messages/catch-up");
    expect(JSON.parse(asked.mock.calls[0]![1].body as string)).toEqual({ at: { channel: "c", since: "m2" } });
    expect(document.body.textContent).toContain("There's nothing new here for Spector to read.");
    await click(button("Dismiss"));
    for (const opening of [from("m3"), { ...from("m2"), catchUp: false }, { ...from("m2"), kind: "group_dm" as const }]) {
      act(() => root.unmount());
      root = createRoot(document.body.appendChild(document.createElement("div")));
      await show(many, null, null, opening);
      expect(listed(document)).toContain("New");
      expect(button("Catch me up")).toBeUndefined();
    }
  });

  it("isn't read while another client's messages are joining it, until the page has them too", async () => {
    await show(theirs(), null, null, { lastReadMessageId: "m3" });
    expect(live.reload).not.toHaveBeenCalled();
    const line = row("m4", "", { kind: "merged", body: { type: "doc", content: [] } });
    arrive({ message: line, people });
    // What it brought stands above, where it can't be seen from here.
    expect(server.markRead).not.toHaveBeenCalledWith("c", "m4");
    expect(live.reload).toHaveBeenCalledTimes(1);
    arrive({ message: row("m5", "five"), people });
    expect(server.markRead).not.toHaveBeenCalledWith("c", "m5");
    // The page read again starts over, with everything, and that's read by being seen.
    await show([row("m0", "from the other client"), ...theirs(), line, row("m5", "five")], null, null, { mergedLine: "m4", unread: { id: "m0", at: "2026-12-22T15:00:00Z", count: 2 }, lastReadMessageId: null });
    expect(listed(document).slice(0, 2)).toEqual(["New", "m0"]);
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m5");
  });

  it("reads the page again when the channel says something about itself, once for each", async () => {
    await show(theirs());
    arrive({ message: row("m4", "four"), people });
    expect(live.reload).not.toHaveBeenCalled();
    arrive({ message: row("m5", "", { kind: "renamed", body: { type: "doc", content: [] } }), people });
    arrive({ message: row("m5", "", { kind: "renamed", body: { type: "doc", content: [] } }), people });
    expect(live.reload).toHaveBeenCalledTimes(1);
  });

  it("is told of when it starts further back than what's loaded, with a way there", async () => {
    await show(theirs(), null, null, { unread: { id: "far", at: "2026-12-21T14:14:00Z", count: 1204 }, lastReadMessageId: "before", hasOlder: true });
    expect(listed(document)).toEqual(["m1", "m2", "m3"]);
    expect(banner()).toContain("1,204 new messages since yesterday at 9:14 AM");
    await click(button("Jump to unread"));
    expect(router.push).toHaveBeenCalledWith("/messages/c?new=far");
    await click(button("Mark as read"));
    expect(banner()).toBeNull();
  });

  it("is where the conversation opens, for someone who starts where they left off, and isn't read before they reach its end", async () => {
    scrolls();
    await show(theirs(), null, null, { unread: { id: "m2", at: "2026-12-22T15:02:00Z", count: 2 }, start: "m2", lastReadMessageId: "m1", prefs: { reading: "left_off" } });
    expect(scrollWithin).toHaveBeenCalledWith(document.querySelector('[aria-label="New messages"]'));
    expect(document.querySelector("[data-highlighted]")).toBeNull();
    expect(server.markRead).not.toHaveBeenCalled();
    const list = document.querySelector('[role="log"]')!.parentElement!;
    list.scrollTop = 0;
    await act(async () => void list.dispatchEvent(new Event("scroll")));
    expect(server.markRead).toHaveBeenCalledWith("c", "m3");
  });

  it("isn't read by a link to an older message", async () => {
    scrolls();
    await show(theirs(), "m1", null, { unread: { id: "m3", at: "2026-12-22T15:03:00Z", count: 1 }, lastReadMessageId: "m2" });
    expect(server.markRead).not.toHaveBeenCalled();
  });

  it("stays new until it's marked read, for someone who chose that, and so does what comes meanwhile", async () => {
    await show(theirs(), null, null, { lastReadMessageId: "m3", prefs: { reading: "newest_unread" } });
    expect(banner()).toBeNull();
    arrive({ message: row("m4", "four"), people });
    arrive({ message: row("m5", "mine", { authorId: "dana" }), people });
    arrive({ message: row("m6", "six"), people });
    expect(listed(document)).toEqual(["m1", "m2", "m3", "New", "m4", "m5", "m6"]);
    expect(banner()).toContain("2 new messages since 10:04 AM");
    expect(button("Jump to unread")).toBeUndefined();
    expect(server.markRead).not.toHaveBeenCalled();

    await click(button("Mark as read"));
    expect(server.markRead).toHaveBeenCalledWith("c", "m6");
    expect(banner()).toBeNull();
    expect(listed(document)).not.toContain("New");
    arrive({ message: row("m7", "seven"), people });
    expect(listed(document).slice(-2)).toEqual(["New", "m7"]);
    expect(banner()).toContain("1 new message since 10:07 AM");
  });

  it("is said by a screen reader as it comes, unless they turned that off", async () => {
    await show(theirs());
    expect(document.querySelector('[role="log"]')!.getAttribute("aria-live")).toBe("polite");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await show(theirs(), null, null, { prefs: { announce: false } });
    expect(document.querySelector('[role="log"]')!.getAttribute("aria-live")).toBe("off");
  });
});

describe("the channel's own lines", () => {
  const line = (id: string, kind: MessageRow["kind"], authorId: string, bodyText = "", by?: string) => row(id, "", { kind, authorId, bodyText, body: { type: "doc", content: [], ...(by && { by }) } });
  const lines = () => [...document.querySelectorAll('[role="log"] p')].filter((p) => p.querySelector("time")).map((p) => p.textContent!.replace(/\s+/g, " ").trim());

  it("say who came, a run of them as one, which names everyone when asked", async () => {
    const more = [...people, { id: "priya", name: "Priya Shah" }, { id: "lee", name: "Lee Park" }];
    await show([row("m1", "hello")]);
    for (const [i, p] of more.entries()) arrive({ message: line(`m${i + 2}`, "joined", p.id), people: more });
    expect(lines()).toContainEqual("You, Sam Reyes and 2 others joined 10:05 AM");
    await click(button("You, Sam Reyes and 2 others"));
    expect(lines()).toContainEqual("You, Sam Reyes, Priya Shah, Lee Park joined 10:05 AM");
  });

  it("say who added whom, and what someone changed", async () => {
    await show([line("m1", "joined", "sam", "", "dana"), line("m2", "topic", "sam", "set the topic to “Closing on the 4th”")]);
    expect(lines()).toEqual(["Sam Reyes was added by you 10:01 AM", "Sam Reyes set the topic to “Closing on the 4th” 10:02 AM"]);
  });
});

describe("the messages, from the keyboard", () => {
  const stops = () => [...document.querySelectorAll('[role="article"][tabindex="0"]')].map((m) => m.getAttribute("data-message-id"));
  const arrow = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

  it("are one stop, the newest first, and the arrows go from one to the next", async () => {
    await show([row("m1", "one"), row("m2", "two"), row("m3", "three")]);
    expect(stops()).toEqual(["m3"]);
    act(() => message("m3").focus());
    arrow("ArrowUp");
    arrow("ArrowUp");
    expect(document.activeElement).toBe(message("m1"));
    expect(stops()).toEqual(["m1"]);
    arrow("ArrowUp");
    arrow("ArrowDown");
    expect(document.activeElement).toBe(message("m2"));
    expect(scrollWithin).toHaveBeenLastCalledWith(message("m2"), { block: "nearest" });
  });

  it("are gone to at what was just sent, and not where they were left", async () => {
    posting.mockImplementation(({ clientMsgId }) => ({ ok: true, data: row("m3", "three", { authorId: "dana", clientMsgId }) }));
    await show([row("m1", "one"), row("m2", "two")]);
    act(() => message("m1").focus());
    act(() => field(document).focus());
    expect(stops()).toEqual(["m1"]);
    await post("three", document);
    expect(stops()).toEqual(["m3"]);
  });
});

describe("the other tabs", () => {
  it("don't mark a message read before it's been on screen", async () => {
    await show([row("m1", "one")]);
    await tab("Files");
    arrive({ message: row("m2", "for your eyes"), people });
    expect(server.markRead).not.toHaveBeenCalled();
    await tab("Messages");
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m2");
  });

  it("go to a pinned message again when the address already names it", async () => {
    server.channelPins.mockResolvedValue({ ok: true, data: { messages: [row("m1", "one", { pinned: true })], authors: people } });
    await show([row("m1", "one", { pinned: true }), row("m2", "two")], "m1");
    await tab("Pins");
    scrollWithin.mockClear();
    await click([...document.querySelectorAll<HTMLElement>("a")].find((a) => a.textContent === "Go to message")!);
    expect(selected()).toBe("Messages");
    expect(scrollWithin).toHaveBeenCalledWith(expect.objectContaining({ textContent: expect.stringContaining("one") }), { block: "center" });
  });

  it("take a dropped file to the composer", async () => {
    await show([row("m1", "one")]);
    await tab("Files");
    expect(await drop("lease.pdf")).toBe(true);
    expect(server.startUploads).toHaveBeenCalledWith("c", [expect.objectContaining({ name: "lease.pdf" })]);
    expect(selected()).toBe("Messages");
  });
});

describe("editing", () => {
  const HALE = { kind: "matter" as const, id: "5eed3000-0000-4000-8000-000000000001", title: "Hale v. Ortiz" };
  const said = (text: string): MessageRow => ({ ...row("m1", ""), ...composeMessage({ text, mentions: [{ ...HALE, label: HALE.title }] }), authorId: "dana", records: [HALE] });
  const field = () => document.querySelector<HTMLTextAreaElement>('[aria-label="Edit message"]')!;
  const type = (value: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
      field().dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
    });
  const press = (key: string, more: KeyboardEventInit = {}) => act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })));
  const open = async (text: string) => {
    await show([said(text)]);
    // From an empty field, ↑ edits your last message.
    await act(async () => void document.querySelector("textarea")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true })));
  };

  it("keeps the records it names, and names people as a new message does", async () => {
    threads.composerFor.mockResolvedValue({ ok: true, data: { people: [{ id: "sam", label: "Sam Reyes", hint: null }], draft: null } });
    server.editMessage.mockResolvedValue({ ok: true, data: said("saved") });
    await open("Notes on @Hale v. Ortiz");
    expect(field().value).toBe("Notes on @Hale v. Ortiz");
    type("Notes on @Hale v. Ortiz, @sa");
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.textContent)).toEqual(["Sam Reyes"]);
    // The first closes the list, and the text is still being edited.
    await press("Escape");
    expect(document.querySelector('[role="option"]')).toBeNull();
    type("Notes on @Hale v. Ortiz, @sam");
    await press("Enter");
    expect(server.editMessage).not.toHaveBeenCalled();
    await press("Enter");
    expect(server.editMessage).toHaveBeenCalledWith("m1", {
      text: "Notes on @Hale v. Ortiz, @Sam Reyes ",
      mentions: [{ id: HALE.id, kind: "matter", label: "Hale v. Ortiz" }, { id: "sam", label: "Sam Reyes", name: "Sam Reyes" }],
    });
  });

  it("has the shortcuts for formatting, and Escape leaves it as it was", async () => {
    threads.composerFor.mockResolvedValue({ ok: false, error: "Not now." });
    await open("the draft");
    act(() => field().setSelectionRange(4, 9));
    await press("b", { metaKey: true });
    expect(field().value).toBe("the *draft*");
    await press("Escape");
    expect(field()).toBeNull();
    expect(server.editMessage).not.toHaveBeenCalled();
  });
});

describe("deleting", () => {
  it("says so when it couldn't reach the server", async () => {
    server.deleteMessage.mockRejectedValue(new Error("offline"));
    await show([row("m1", "mine", { authorId: "dana" })]);
    await choose("Delete message", "m1");
    await click(button("Delete", document.querySelector('[role="dialog"]')!));
    expect(message("m1").textContent).toContain("You're offline. The message wasn't deleted.");
  });

  it("isn't offered while the matter is on legal hold, which the channel says at its top", async () => {
    const hold = { reason: "Litigation expected with the landlord", placedAt: "2026-12-20T15:00:00.000Z", placedBy: "Dana Okafor" };
    const record = { kind: "matter" as const, id: "matter-1", label: "Bell dispute" };
    await show([row("m1", "mine", { authorId: "dana" })], null, null, { hold, record });
    expect(document.body.textContent).toContain("On legal hold: messages and files here can’t be deleted. Litigation expected with the landlord");
    expect(button("Manage")).toBeUndefined();
    await menu("m1");
    const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.startsWith("Delete message"))!;
    expect(item.textContent).toBe("Delete messageOn legal hold");
    expect(item.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("the channel of a matter somebody can only look at", () => {
  const viewed = { canPost: false, onlyView: "matter" as const, record: { kind: "matter" as const, id: "matter-1", label: "Bell dispute" } };
  const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent);

  it("is read, says why there's nowhere to write, and takes no file", async () => {
    await show([row("m1", "The lease is signed"), row("m2", "mine", { authorId: "dana" })], null, null, { ...viewed, joined: false });
    expect(message("m1").textContent).toContain("The lease is signed");
    expect(document.body.textContent).toContain("You can view this matter, so you can read its channel but not post in it.");
    expect(document.querySelector("textarea")).toBeNull();
    expect(button("Join channel")).toBeUndefined();
    expect(await drop("Plan.pdf")).toBe(false);
  });

  it("can still be asked about, in its conversation and in a thread, where nothing is posted by it", async () => {
    const fetched = vi.fn(async () => Response.json({ reading: { status: "not_said", since: null }, read: { from: null, to: "2026-12-22T15:30:00Z" }, share: false, filed: true, notRead: [] }));
    vi.stubGlobal("fetch", fetched);
    try {
      const first = row("m1", "The lease is signed", { replyCount: 1 });
      await show([first], null, null, viewed);
      expect(document.querySelector('[aria-label="Ask Spector about this conversation"]')).toBeNull();
      await show([first], null, { rootId: "m1", channelId: "c", messages: [first, row("m2", "Good", { threadParentId: "m1" })], authors: people, hasOlder: false, following: true, readAt: null, draft: null }, { ...viewed, spector: true });
      const fields = [...document.querySelectorAll<HTMLInputElement>('[aria-label="Ask Spector about this conversation"]')];
      expect(fields).toHaveLength(2);
      for (const field of fields) {
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "  Who signed it? ");
          field.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const button = field.form!.querySelector<HTMLButtonElement>('[type="submit"]')!;
        button.focus();
        await act(async () => button.click());
        expect(field.value).toBe("");
        expect(document.activeElement).toBe(field);
      }
      const asked = (fetched.mock.calls as unknown as [string, RequestInit][]).filter(([url]) => url === "/api/messages/c/spector").map(([, init]) => JSON.parse(init.body as string) as object);
      expect(asked).toMatchObject([
        { question: "Who signed it?", thread: null, namesRecord: false },
        { question: "Who signed it?", thread: "m1", namesRecord: false },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers on a message what's their own, and nothing that changes it or makes work from it", async () => {
    await show([row("m1", "mine", { authorId: "dana" })], null, null, viewed);
    await menu("m1");
    expect(items()).toEqual(expect.arrayContaining(["Remind me", "Copy link"]));
    for (const not of ["Edit message", "Delete message", "Pin to this conversation", "Create or link a task", "Create event"]) expect(items()).not.toContain(not);
    expect(button("Add reaction", message("m1"))).toBeUndefined();
  });
});

describe("what an edited message said before", () => {
  const edited = { editedAt: "2026-12-22T15:20:00.000Z" };
  const said = (text: string) => row("m1", text).body;

  it("is there for its author, owners and admins, the first one last", async () => {
    records.loadVersions.mockResolvedValue({
      ok: true,
      data: [
        { body: said("Closing is on the 15th"), at: "2026-12-22T15:10:00.000Z" },
        { body: said("Closing is on the 14th"), at: "2026-12-22T15:01:00.000Z" },
      ],
    });
    await show([row("m1", "Closing is on the 16th", edited)], null, null, { canModerate: true });
    await click(button("(edited), see earlier versions"));
    const versions = [...document.querySelectorAll('[role="dialog"] ol > li')].map((li) => li.textContent);
    expect(records.loadVersions).toHaveBeenCalledWith("m1");
    expect(versions).toHaveLength(3);
    expect(versions[0]).toMatch(/^Now, .*10:20:00 AMClosing is on the 16th$/);
    expect(versions[1]).toMatch(/10:10:00 AMClosing is on the 15th$/);
    expect(versions[2]).toMatch(/^First sent, .*10:01:00 AMClosing is on the 14th$/);
  });

  it("isn't for anyone else, who only sees that it was edited", async () => {
    await show([row("m1", "Closing is on the 16th", edited)]);
    expect(message("m1").textContent).toContain("(edited)");
    expect(button("(edited), see earlier versions")).toBeUndefined();
    await menu("m1");
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).not.toContain("See earlier versions");
  });
});

it("one marked not sent, which was stored after all, is there once", async () => {
  const mine = row("m2", "See you at noon.", { authorId: "dana", clientMsgId: "after-all" });
  await show([row("m1", "the terms")]);
  await left({ ...mine, id: "pending-after-all", pending: "failed" }, "It waited here for more than a day, so read it over first.");
  expect(button("Retry")).toBeDefined();
  // Someone else's of the same id is theirs.
  arrive({ message: row("m3", "Hello.", { clientMsgId: "after-all" }), people: [] });
  expect(button("Retry")).toBeDefined();
  arrive({ message: mine, people: [] });
  await act(async () => {});
  expect(button("Retry")).toBeUndefined();
  expect(document.querySelectorAll('[role="log"] [data-message-id]')).toHaveLength(3);
  expect(localStorage.getItem("spector-messages:dana:unsent/after-all")).toBeNull();
});

describe("holding a message on a phone", () => {
  const touch = (type: string, init: PointerEventInit = {}) =>
    act(async () => void message("m1").dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true, clientX: 100, clientY: 100, ...init })));
  const held = () => act(() => new Promise<void>((r) => setTimeout(r, 500)));
  const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
  const inSheet = (name: string) => [...(sheet()?.querySelectorAll<HTMLElement>("button") ?? [])].find((b) => b.textContent === name)!;
  /** A click with the press before it, as a finger makes one. */
  const tap = async (el: HTMLElement) => {
    await act(async () => void el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true })));
    await click(el);
  };

  it("opens what can be done with it, and lifting the finger doesn't tap what's under it", async () => {
    server.react.mockResolvedValue(done);
    await show([row("m1", "the terms", { authorId: "dana" })]);
    await touch("pointerdown");
    expect(sheet()).toBeNull();
    await held();
    expect([...sheet()!.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Reply in thread", "Save for later", "Copy text", "Mark unread", "Remind me", "Copy link", "Pin to this conversation", "Create or link a task", "Create event", "Edit message", "Delete message"]);
    await touch("pointerup");
    const tapped = new MouseEvent("click", { bubbles: true, cancelable: true });
    message("m1").dispatchEvent(tapped);
    expect(tapped.defaultPrevented).toBe(true);

    await click(sheet()!.querySelector<HTMLElement>('[aria-label^="React with"]')!);
    expect(sheet()).toBeNull();
    expect(server.react).toHaveBeenCalledTimes(1);
  });

  it("takes the click that ends the hold for nothing on the sheet too, and what's pressed next as meant", async () => {
    server.react.mockResolvedValue(done);
    await show([row("m1", "the terms")]);
    await touch("pointerdown");
    await held();
    await touch("pointerup");
    // The sheet came up under the finger.
    await click(inSheet("Create or link a task"));
    expect(inSheet("Create or link a task")).toBeDefined();
    await tap(sheet()!.querySelector<HTMLElement>('[aria-label^="React with"]')!);
    expect(server.react).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it("waits for that click no longer than one takes to come, for the phones that send none", async () => {
    server.react.mockResolvedValue(done);
    await show([row("m1", "the terms")]);
    await touch("pointerdown");
    await held();
    await touch("pointerup");
    await held();
    // Enter on a button is a click with no press before it.
    await click(sheet()!.querySelector<HTMLElement>('[aria-label^="React with"]')!);
    expect(server.react).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it("runs what's pressed in the sheet, however long the finger is on it", async () => {
    server.react.mockResolvedValue(done);
    await show([row("m1", "the terms")]);
    await touch("pointerdown");
    await held();
    await touch("pointerup");
    const reaction = sheet()!.querySelector<HTMLElement>('[aria-label^="React with"]')!;
    await act(async () => void reaction.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch", isPrimary: true })));
    await held();
    await click(reaction);
    expect(server.react).toHaveBeenCalledTimes(1);
    expect(sheet()).toBeNull();
  });

  it("does nothing to one that wasn't sent, whose buttons work all the same", async () => {
    posting.mockResolvedValue({ ok: false, error: "No." });
    await show([row("m0", "the terms")]);
    await left(row("m1", "mine", { id: "m1", authorId: "dana", clientMsgId: "held", createdAt: new Date().toISOString(), pending: "failed" }), "No.");
    await touch("pointerdown");
    await held();
    await touch("pointerup");
    expect(sheet()).toBeNull();
    await click(button("Retry", message("m1")));
    expect(posting).toHaveBeenCalledTimes(1);
  });

  it("closes with Back, and so does the thread that's opened from it", async () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes("width"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    threads.openThread.mockResolvedValue({ ok: true, data: { rootId: "m1", channelId: "c", messages: [row("m1", "the terms")], authors: people, hasOlder: false, following: false, readAt: null, draft: null } });
    await show([row("m1", "the terms")]);
    const entries = history.length;
    const hold = async () => {
      await touch("pointerdown");
      await held();
      await touch("pointerup");
    };
    const thread = () => document.querySelector('[aria-label="Thread"]');
    await hold();
    expect(history.length).toBe(entries + 1);
    history.back();
    await act(() => vi.waitFor(() => expect(sheet()).toBeNull()));

    await hold();
    await tap(inSheet("Reply in thread"));
    await held();
    expect(sheet()).toBeNull();
    expect(thread()).not.toBeNull();
    history.back();
    await act(() => vi.waitFor(() => expect(thread()).toBeNull()));
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("doesn't when the finger scrolls, or it's a mouse", async () => {
    await show([row("m1", "the terms")]);
    await touch("pointerdown");
    await touch("pointermove", { clientY: 130 });
    await held();
    expect(sheet()).toBeNull();
    await touch("pointerdown", { pointerType: "mouse" });
    await held();
    expect(sheet()).toBeNull();
  });
});

describe("a thread", () => {
  const panel = () => document.querySelector<HTMLElement>('[aria-label="Thread"]')!;
  const reply = (id: string, text: string, extra: Partial<MessageRow> = {}) => row(id, text, { threadParentId: "m1", ...extra });
  const page = (messages: MessageRow[], extra: Partial<ThreadPage> = {}): ThreadPage => ({ rootId: messages[0]!.id, channelId: "c", messages, authors: people, hasOlder: false, following: true, readAt: null, draft: null, ...extra });
  const key = (init: KeyboardEventInit, on: EventTarget = document.activeElement!) => act(async () => void on.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
  const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
  /** Stores what's posted, as the server does: under the id it was sent with. */
  const storing = (m: MessageRow) => posting.mockImplementation(({ clientMsgId }) => ({ ok: true, data: { ...m, clientMsgId } }));
  const opening = () => threads.openThread.mockResolvedValue({ ok: true, data: page([row("m1", "the terms")], { following: false }) });

  it("opens beside the conversation, and a reply stays in it", async () => {
    opening();
    storing(reply("m3", "Agreed.", { authorId: "dana" }));
    await show([row("m1", "the terms"), row("m2", "lunch?")]);
    await click(button("Reply in thread", message("m1")));
    expect(threads.openThread).toHaveBeenCalledWith("m1");
    expect(shell.closePreview).toHaveBeenCalled();
    expect(document.activeElement).toBe(panel().querySelector("textarea"));

    await post("Agreed.", panel());
    expect(posting).toHaveBeenCalledWith(expect.objectContaining({ channel: "c", typed: { text: "Agreed.", mentions: [] }, reply: { to: "m1", alsoInChannel: false } }));
    expect(listed(panel())).toEqual(["m1", "m3"]);
    expect(listed(document)).toEqual(["m1", "m2"]);
    // Whoever replies follows the thread, and has read it.
    expect(button("Turn off notifications for replies", panel())).toBeTruthy();
    expect(threads.readThread).not.toHaveBeenCalled();
  });

  it("shows a reply that's also sent to the channel in both, once", async () => {
    opening();
    const stored = reply("m3", "Agreed.", { authorId: "dana", alsoInChannel: true });
    storing(stored);
    await show([row("m1", "the terms"), row("m2", "lunch?")]);
    await click(button("Reply in thread", message("m1")));
    await click(panel().querySelector<HTMLElement>('[role="checkbox"]')!);
    await post("Agreed.", panel());
    expect(posting).toHaveBeenCalledWith(expect.objectContaining({ reply: { to: "m1", alsoInChannel: true } }));
    arrive({ message: { ...stored, clientMsgId: posting.mock.calls[0]![0].clientMsgId }, people });
    expect(listed(panel())).toEqual(["m1", "m3"]);
    expect(listed(document)).toEqual(["m1", "m2", "m3"]);
  });

  it("shows what a reply in the channel answers, with its records by name", async () => {
    const hale = { kind: "matter" as const, id: "5eed3000-0000-4000-8000-000000000001", title: "Hale v. Ortiz" };
    const { body, bodyText } = composeMessage({ text: "The terms for @Hale v. Ortiz", mentions: [{ ...hale, label: hale.title }] });
    const first = row("m1", "", { body, bodyText, records: [hale] });
    const line = (id: string) => [...message(id).querySelectorAll("button")].find((b) => b.textContent!.startsWith("Replied to"))?.textContent;
    threads.openThread.mockResolvedValue({ ok: true, data: page([first], { following: false }) });
    const { promise, settle } = promised<Sent>();
    posting.mockReturnValue(promise);
    const answer = { alsoInChannel: true, parentText: bodyText };
    await show([first, reply("m2", "Read it.", { ...answer, parentChips: { body, records: [hale] } }), reply("m3", "So have I.", { ...answer, parentChips: { body, records: null } })]);
    expect([line("m2"), line("m3")]).toEqual(["Replied to a thread:The terms for Hale v. Ortiz", "Replied to a thread:The terms for [matter]"]);
    // Before it's stored too.
    await click(button("Reply in thread", message("m1")));
    await click(panel().querySelector<HTMLElement>('[role="checkbox"]')!);
    await post("Agreed.", panel());
    expect(line(listed(document).at(-1)!)).toBe("Replied to a thread:The terms for Hale v. Ortiz");
    await settle({ ok: false, error: "Not now." });
  });

  it("opens with the reply a link leads to, and takes in what a colleague says", async () => {
    const held = page([row("m1", "the terms", { replyCount: 2 }), reply("m2", "Is 2.3 new?", { authorId: "dana" }), reply("m3", "Yes.")], { readAt: "2026-12-22T15:02:00.000Z" });
    await show([row("m1", "the terms", { replyCount: 2 })], "m3", held);
    expect(threads.openThread).not.toHaveBeenCalled();
    expect(listed(panel())).toEqual(["m1", "m2", "New", "m3"]);
    expect(scrollWithin).toHaveBeenCalledWith(expect.objectContaining({ textContent: expect.stringContaining("Yes.") }), { block: "center" });
    expect(threads.readThread).toHaveBeenLastCalledWith("m3");

    arrive({ message: reply("m4", "It caps us at the price."), people });
    expect(listed(panel())).toEqual(["m1", "m2", "New", "m3", "m4"]);
    expect(threads.readThread).toHaveBeenLastCalledWith("m4");
    expect(listed(document)).toEqual(["m1"]);
  });

  it("is read when it's opened at a reply of your own that you marked unread", async () => {
    const mine = reply("m3", "Call them back.", { authorId: "dana" });
    await show([row("m1", "the terms")], null, page([row("m1", "the terms"), reply("m2", "Is 2.3 new?"), mine], { readAt: "2026-12-22T15:02:00.000Z" }));
    expect(listed(panel())).toEqual(["m1", "m2", "New", "m3"]);
    expect(threads.readThread.mock.calls).toEqual([["m3"]]);
  });

  it("isn't read while a reply can't be told so, and is the next time it's looked at", async () => {
    threads.readThread.mockRejectedValueOnce(new Error("offline"));
    await show([row("m1", "the terms")], null, page([row("m1", "the terms"), reply("m2", "Is 2.3 new?")]));
    expect(threads.readThread).toHaveBeenCalledTimes(1);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(threads.readThread).toHaveBeenCalledTimes(2);
    await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
    expect(threads.readThread).toHaveBeenCalledTimes(2);
  });

  it("keeps the keyboard when it's opened again before its message had it back", async () => {
    opening();
    await show([row("m1", "the terms"), row("m2", "lunch?")]);
    await click(button("Reply in thread", message("m1")));
    // A slow screen: the frame the message would have the keyboard back in comes after the thread is open again.
    const frames = new Map<number, FrameRequestCallback>();
    let n = 0;
    vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => (frames.set(++n, f), n));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    try {
      await key({ key: ".", metaKey: true });
      expect(panel()).toBeNull();
      await key({ key: ".", metaKey: true }, window);
      expect(document.activeElement).toBe(panel().querySelector("textarea"));
      await act(async () => [...frames.values()].forEach((f) => f(0)));
      expect(document.activeElement).toBe(panel().querySelector("textarea"));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("gives the keyboard back to its message, and ⌘. brings it back", async () => {
    opening();
    await show([row("m1", "the terms"), row("m2", "lunch?")]);
    await key({ key: ".", metaKey: true }, window);
    expect(panel()).toBeNull();
    await click(button("Reply in thread", message("m1")));
    await key({ key: "Escape" });
    await frame();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(message("m1"));
    await key({ key: ".", metaKey: true });
    expect(document.activeElement).toBe(panel().querySelector("textarea"));
    await key({ key: ".", metaKey: true });
    expect(panel()).toBeNull();
  });

  it("can be asked for again when it didn't open", async () => {
    threads.openThread.mockRejectedValueOnce(new Error("offline"));
    await show([row("m1", "the terms")]);
    await click(button("Reply in thread", message("m1")));
    expect(panel().textContent).toContain("You're offline. The thread wasn't opened.");
    opening();
    await click(button("Try again", panel()));
    expect(panel().textContent).not.toContain("wasn't opened");
    expect(button("Get notified about new replies", panel())).toBeTruthy();
  });

  it("keeps a draft it had when you type before it has loaded, and saves the two together", async () => {
    vi.useFakeTimers();
    try {
      const answer = promised();
      threads.openThread.mockReturnValue(answer.promise);
      const saved = { text: "Section 5.1 needs work.", mentions: [{ id: "sam", label: "Sam Reyes" }] };
      await show([row("m1", "the terms", { id: "t-draft" })]);
      await click(button("Reply in thread", message("t-draft")));
      await type("Also 7.2", panel());
      await act(async () => void vi.advanceTimersByTime(2_000));
      expect(server.saveDraft).not.toHaveBeenCalled();
      await answer.settle({ ok: true, data: page([row("m1", "the terms", { id: "t-draft" })], { draft: saved }) });
      expect(field(panel()).value).toBe("Section 5.1 needs work.\nAlso 7.2");
      expect(server.saveDraft).toHaveBeenLastCalledWith("c", { text: "Section 5.1 needs work.\nAlso 7.2", mentions: saved.mentions }, "t-draft");
      // Closed and opened again, it's the one on this page, once.
      await key({ key: "Escape" });
      await click(button("Reply in thread", message("t-draft")));
      expect(field(panel()).value).toBe("Section 5.1 needs work.\nAlso 7.2");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps its files when it's closed and opened again", async () => {
    class Upload {
      upload = {};
      status = 200;
      onload?: () => void;
      open() {}
      setRequestHeader() {}
      send() {
        sending = () => act(async () => this.onload?.());
      }
    }
    let sending = async () => {};
    vi.stubGlobal("XMLHttpRequest", Upload);
    server.startUploads.mockResolvedValueOnce({ ok: true, data: [{ id: "f1", mime: "application/pdf", uploadUrl: "https://files.example/f1" }] } as never);
    const thread = [row("m1", "the terms", { id: "t-files" })];
    threads.openThread.mockResolvedValue({ ok: true, data: page(thread) });
    storing(row("m3", "Signed.", { authorId: "dana", threadParentId: "t-files" }));
    await show(thread);
    await click(button("Reply in thread", message("t-files")));
    await type("Signed.", panel());
    await drop("signed-lease.pdf");
    await key({ key: "Escape" });
    // The rest of it goes up meanwhile.
    await sending();
    await click(button("Reply in thread", message("t-files")));
    expect(panel().querySelector('[aria-label="Attached files"]')!.textContent).toContain("signed-lease.pdf");
    await enter(panel());
    expect(posting).toHaveBeenCalledWith(expect.objectContaining({ typed: { text: "Signed.", mentions: [] }, files: ["f1"], reply: { to: "t-files", alsoInChannel: false } }));
    expect(server.discardUploads).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("isn't left unread when that wasn't saved, and is read again once you reply", async () => {
    const held = page([row("m1", "the terms"), reply("m2", "Is 2.3 new?"), reply("m3", "Yes.")], { readAt: "2026-12-22T15:03:00.000Z" });
    await show([row("m1", "the terms")], null, held);
    threads.markUnread.mockRejectedValueOnce(new Error("offline"));
    await choose("Mark unread", "m2");
    expect(listed(panel())).toEqual(["m1", "m2", "m3"]);
    expect(panel().textContent).toContain("You're offline. Nothing changed.");
    await choose("Mark unread", "m2");
    expect(listed(panel())).toEqual(["m1", "New", "m2", "m3"]);
    expect(panel().textContent).not.toContain("Nothing changed.");
    arrive({ message: reply("m4", "And 2.4."), people });
    expect(threads.readThread).not.toHaveBeenCalled();
    storing(reply("m5", "Thanks.", { authorId: "dana" }));
    await post("Thanks.", panel());
    arrive({ message: reply("m6", "Any time."), people });
    expect(threads.readThread).toHaveBeenLastCalledWith("m6");
  });

  it("takes a dropped file while you're writing in it", async () => {
    opening();
    await show([row("m1", "the terms")]);
    await click(button("Reply in thread", message("m1")));
    // Uploads are refused here, and the composer that took the file says so.
    const refused = (within: Element) => within.textContent!.split("Not now.").length - 1;
    await drop("markup.pdf");
    expect([refused(panel()), refused(document.body)]).toEqual([1, 1]);
    act(() => document.querySelector("textarea")!.focus());
    await drop("lease.pdf");
    expect([refused(panel()), refused(document.body)]).toEqual([1, 2]);
  });
});

describe("a message put off", () => {
  it("is unread from there on, until you say you've read it", async () => {
    await show([row("m1", "one"), row("m2", "two"), row("m3", "three")]);
    await choose("Mark unread", "m2");
    expect(threads.markUnread).toHaveBeenCalledWith("m2", false);
    expect(listed(document)).toEqual(["m1", "New", "m2", "m3"]);
    // Being on screen doesn't read it again.
    arrive({ message: row("m4", "four"), people });
    expect(server.markRead).not.toHaveBeenCalled();
    await act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(server.markRead).toHaveBeenCalledWith("c", "m4");
  });

  it("is unread here too when it was put off in another window", async () => {
    const said = [row("m1", "one"), row("m2", "two"), row("m3", "three")];
    const escape = () => act(async () => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await show(said);
    expect(listed(document)).toEqual(["m1", "m2", "m3"]);
    const off = { unread: { id: "m2", at: said[1]!.createdAt, count: 2 }, lastReadMessageId: "m1" };
    await show(said, null, null, off);
    expect(listed(document)).toEqual(["m1", "New", "m2", "m3"]);
    arrive({ message: row("m4", "four"), people });
    expect(server.markRead).not.toHaveBeenCalled();
    await escape();
    expect(server.markRead.mock.calls).toEqual([["c", "m4"]]);

    // Put off here and read again at once, before the page knows of either.
    await show([...said, row("m4", "four")]);
    await choose("Mark unread", "m2");
    await escape();
    await show([...said, row("m4", "four")], null, null, off);
    arrive({ message: row("m5", "five"), people });
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m5");
  });

  it("isn't when that's refused: it says why, and reading goes on as it was", async () => {
    threads.markUnread.mockResolvedValueOnce({ ok: false, error: "Post in it to join." } as never);
    await show([row("m1", "one"), row("m2", "two"), row("m3", "three")]);
    await choose("Mark unread", "m2");
    expect(listed(document)).toEqual(["m1", "m2", "m3"]);
    expect(message("m2").textContent).toContain("Post in it to join.");
    arrive({ message: row("m4", "four"), people });
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m4");
  });

  it("is read again once you answer in the conversation", async () => {
    await show([row("m1", "one"), row("m2", "two"), row("m3", "three")]);
    await choose("Mark unread", "m2");
    posting.mockImplementation(({ clientMsgId }) => ({ ok: true, data: row("m4", "On it.", { authorId: "dana", clientMsgId }) }));
    await post("On it.", document);
    arrive({ message: row("m5", "Thanks"), people });
    expect(server.markRead).toHaveBeenLastCalledWith("c", "m5");
  });

  it("isn't shown as saved when that was refused", async () => {
    const answer = promised();
    threads.saveForLater.mockReturnValue(answer.promise);
    await show([row("m1", "one")]);
    await click(button("Save for later", message("m1")));
    expect(threads.saveForLater).toHaveBeenCalledWith("m1", "in_progress");
    expect(button("Remove from Later", message("m1"))).toBeTruthy();
    await answer.settle({ ok: false, error: "That message isn't there anymore." });
    expect(button("Save for later", message("m1"))).toBeTruthy();
    expect(message("m1").textContent).toContain("That message isn't there anymore.");
  });
});

describe("an event from a message", () => {
  it("opens Calendar's new event with it, and isn't offered in a direct message", async () => {
    await show([row("m1", "Call with the clerk")], null, null, { record: { kind: "matter", id: "matter-1", label: "Bellhaven" } });
    await menu("m1");
    const item = [...document.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]')].find((i) => i.textContent === "Create event")!;
    expect(Object.fromEntries(new URL(item.href).searchParams)).toEqual({ title: "Call with the clerk", description: `From a message in #bell-dispute: ${location.origin}/messages/c?m=m1`, matter: "matter-1" });
    await act(async () => void item.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await show([row("m1", "Call with the clerk")], null, null, { kind: "dm", title: "Sam Reyes" });
    await menu("m1");
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).not.toContain("Create event");
  });
});

describe("a task from a message", () => {
  it("names whoever it's for, though they haven't written here", async () => {
    const priya = { id: "priya", name: "Priya Natarajan" };
    tasks.loadTaskOptions.mockResolvedValue({ ok: true, data: { record: { kind: "matter", label: "Bellhaven" }, people: [people[0]!, priya], open: [] } });
    tasks.makeTask.mockResolvedValue({ ok: true, data: row("m1", "Can someone redline 5.1?", { tasks: [{ id: "t1", title: "Redline 5.1", ownerId: "priya", dueAt: null, doneAt: null }] } as Partial<MessageRow>) });
    await show([row("m1", "Can someone redline 5.1?")]);
    await choose("Create or link a task", "m1");
    await click(button("Create task"));
    expect(message("m1").textContent).toContain("Priya Natarajan");
  });
});
