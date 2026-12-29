// @vitest-environment jsdom
import type { FoundAnswer } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { Found, FoundMessage, SearchNames } from "@/server/messages/search";

const loaders = { moreFound: vi.fn() };
vi.mock("@/server/messages/search-actions", () => loaders);
const colleagues = { openDirect: vi.fn() };
vi.mock("@/server/messages/people-actions", () => colleagues);
const router = { refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), bfcacheId: "1" };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));
vi.mock("@/components/viewer", () => ({ useViewerOrNull: () => ({ id: "dana" }) }));
vi.mock("@/lib/scroll-within", () => ({ scrollWithin: vi.fn() }));
vi.mock("./live", () => ({ useLive: () => ({ presence: {}, here: "active" }) }));
const firm = { names: null as SearchNames | null, refresh: vi.fn() };
vi.mock("./names", () => ({ useNames: () => firm }));

const { SearchProvider, useSearch } = await import("./search-box");
const { SearchScreen } = await import("./search-screen");
const { readKept } = await import("./kept");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let root: Root;
const show = (view: React.ReactNode) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <SearchProvider>{view}</SearchProvider>
      </TooltipProvider>,
    ),
  );
const box = () => document.querySelector<HTMLInputElement>('[role="combobox"]')!;
const options = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.textContent);
const chosen = () => document.querySelector('[role="option"][aria-selected="true"]')?.textContent;
const press = (key: string, more: KeyboardEventInit = {}) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more })));
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), value);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const named = (role: string, name: string) => [...document.querySelectorAll<HTMLElement>(role)].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
let online = true;

let visits = 0;
beforeEach(() => {
  router.bfcacheId = String(++visits);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T16:00:00.000Z") });
  localStorage.clear();
  history.replaceState(null, "", "/messages");
  online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  firm.names = {
    channels: [
      { id: "c1", name: "firm-general", archived: false },
      { id: "c2", name: "vendor-nda", archived: false },
    ],
    people: [
      { id: "dana", name: "Dana Okafor" },
      { id: "rachel", name: "Rachel Torres" },
      { id: "sam", name: "Sam Reyes" },
    ],
  };
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const Field = () => <textarea aria-label="Message" />;

describe("the search box", () => {
  it("opens with ⌘G, searches with Enter, and gives the keyboard back when it's left with Esc", async () => {
    await show(<Field />);
    document.querySelector("textarea")!.focus();
    await press("g", { metaKey: true });
    expect(document.activeElement).toBe(box());
    await press("Escape");
    await settled();
    expect(box()).toBeNull();
    expect(document.activeElement).toBe(document.querySelector("textarea"));

    await press("g", { metaKey: true });
    await type("  indemnity cap ");
    expect(chosen()).toBe("Search for indemnity cap");
    await press("Enter");
    expect(router.push).toHaveBeenCalledWith("/messages/search?q=indemnity+cap");
    expect(box()).toBeNull();
  });

  it("finishes a modifier with Enter or Tab, then searches", async () => {
    await show(<Field />);
    await press("g", { metaKey: true });
    await type("lease from:ra");
    expect(options()).toEqual(["Rachel Torres", "Search for lease from:ra"]);
    await press("Enter");
    expect(box().value).toBe('lease from:"Rachel Torres" ');
    expect(chosen()).toBe('Search for lease from:"Rachel Torres"');
    await type('lease from:"Rachel Torres" in:ven');
    await press("Tab");
    expect(box().value).toBe('lease from:"Rachel Torres" in:#vendor-nda ');
    expect(document.activeElement).toBe(box());
    await press("Enter");
    expect(router.push).toHaveBeenCalledWith(`/messages/search?${new URLSearchParams({ q: 'lease from:"Rachel Torres" in:#vendor-nda' })}`);
  });

  it("searches at once when there's nothing left to finish", async () => {
    await show(<Field />);
    await press("g", { metaKey: true });
    for (const typed of ["from:me", "has:file", "before:2025-12"]) {
      await type(typed);
      expect(chosen()).toBe(`Search for ${typed}`);
    }
    expect(document.body.textContent).toContain("Or type a date");
    await type("-draft");
    expect(options()).toEqual([]);
    expect(document.body.textContent).toContain("Add something to look for, too.");
  });

  it("opens a conversation by its name", async () => {
    await show(<Field />);
    await press("g", { metaKey: true });
    await type("vend");
    expect(options()).toEqual(["Search for vend", "vendor-nda"]);
    await press("ArrowDown");
    await press("Enter");
    expect(router.push).toHaveBeenCalledWith("/messages/c2");

    colleagues.openDirect.mockResolvedValue({ ok: true, data: "dm1" });
    await press("g", { metaKey: true });
    await type("sam");
    await click(document.querySelectorAll('[role="option"]')[1]!);
    expect(colleagues.openDirect).toHaveBeenCalledWith(["sam"]);
    expect(router.push).toHaveBeenLastCalledWith("/messages/dm1");
  });

  it("offers your last five searches, the latest first", async () => {
    await show(<Field />);
    for (const word of ["one", "two", "three", "four", "five", "six", "two"]) {
      await press("g", { metaKey: true });
      await type(word);
      await press("Enter");
    }
    expect(readKept("dana", "searches")).toEqual(["two", "six", "five", "four", "three"]);
    await press("g", { metaKey: true });
    expect(options().slice(0, 6)).toEqual(["two", "six", "five", "four", "three", "in:a channel or a person"]);
    await press("ArrowDown");
    await press("Enter");
    expect(router.push).toHaveBeenLastCalledWith("/messages/search?q=six");
  });

  it("stays, and says why, without a connection", async () => {
    await show(<Field />);
    online = false;
    await press("g", { metaKey: true });
    await type("indemnity");
    await press("Enter");
    expect(router.push).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("You’re offline. Search needs a connection.");
    expect(box().value).toBe("indemnity");
  });

  it("finds you by your own name as well as by me", async () => {
    await show(<Field />);
    await press("g", { metaKey: true });
    await type("from:");
    expect(options()).toEqual(["meYou", "Rachel Torres", "Sam Reyes"]);
    await type("from:dan");
    expect(options()).toEqual(["Dana OkaforYou", "Search for from:dan"]);
    await type("dana");
    expect(options()).toEqual(["Search for dana", "Dana OkaforYou"]);
  });

  it("offers a name two people have once", async () => {
    firm.names = { channels: [], people: [{ id: "sam", name: "Sam Reyes" }, { id: "sam2", name: "Sam Reyes" }] };
    await show(<Field />);
    await press("g", { metaKey: true });
    await type("from:sam");
    expect(options()).toEqual(["Sam Reyes", "Search for from:sam"]);
    // To write to, they're two.
    await type("sam");
    expect(options()).toEqual(["Search for sam", "Sam ReyesDirect message", "Sam ReyesDirect message"]);
  });

  it("on a phone closes with Back, and the page it goes to takes its step", async () => {
    window.matchMedia = ((query: string) => ({ matches: query.includes("width"), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    await show(<Field />);
    const entries = history.length;
    await press("g", { metaKey: true });
    expect(history.length).toBe(entries + 1);
    history.back();
    await act(() => vi.waitFor(() => expect(box()).toBeNull()));
    await press("g", { metaKey: true });
    await type("indemnity");
    await press("Enter");
    expect(router.replace).toHaveBeenCalledWith("/messages/search?q=indemnity");
    expect(router.push).not.toHaveBeenCalled();
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it("searches for what's picked at once, when a filter opened it", async () => {
    const Filter = () => {
      const { open } = useSearch();
      return <button onClick={() => open("lease from:", true)}>From</button>;
    };
    await show(<Filter />);
    history.replaceState(null, "", "/messages/search?q=lease&tab=files&sort=newest");
    await click(named("button", "From"));
    expect(options()).toEqual(["meYou", "Rachel Torres", "Sam Reyes", "Search for lease from:"]);
    await press("ArrowDown");
    await press("Enter");
    expect(router.push).toHaveBeenCalledWith(`/messages/search?${new URLSearchParams({ q: 'lease from:"Rachel Torres"', tab: "files", sort: "newest" })}`);
  });
});

const message = (id: string, extra: Partial<FoundMessage> = {}): FoundMessage => ({
  id,
  channelId: "c2",
  where: "#vendor-nda",
  authorId: "sam",
  author: "Sam Reyes",
  at: "2026-12-22T15:00:00.000Z",
  line: { text: `The lease ${id}`, marks: [[4, 9]] },
  files: [],
  inThread: false,
  replies: 0,
  ...extra,
});
const found = (over: Partial<Found> = {}): Found => ({ counts: { messages: 0, files: 0, channels: 0, people: 0 }, messages: [], files: [], channels: [], people: [], unknown: [], ...over });
const screen = (text: string, first: Found) => <SearchScreen text={text} tab="messages" sort="relevant" result={{ state: "found", found: first }} timeZone="America/New_York" now="2026-12-22T16:00:00.000Z" />;
const rows = () => [...document.querySelectorAll('[role="tabpanel"] li')];

describe("what a search found", () => {
  it("marks the words in each message, and leads to it", async () => {
    await show(screen("lease", found({ counts: { messages: 2, files: 0, channels: 0, people: 0 }, messages: [message("m1", { inThread: true }), message("m2", { where: "You", replies: 2, files: ["lease.pdf"] })] })));
    expect(rows().map((r) => r.querySelector("mark")!.textContent)).toEqual(["lease", "lease"]);
    expect(rows()[0]!.textContent).toContain("in a thread in #vendor-nda");
    expect(rows()[1]!.textContent).toContain("in your own messages");
    expect(rows()[1]!.textContent).toContain("lease.pdf2 replies");
    expect(rows()[0]!.querySelector("a")!.getAttribute("href")).toBe("/messages/c2?m=m1");
  });

  it("shows more, once each, and goes on from the first of them", async () => {
    await show(screen("lease", found({ counts: { messages: 3, files: 0, channels: 0, people: 0 }, messages: [message("m1"), message("m2")] })));
    loaders.moreFound.mockResolvedValue({ ok: true, data: { state: "found", found: found({ counts: { messages: 3, files: 0, channels: 0, people: 0 }, messages: [message("m2"), message("m3")] }) } });
    await click(named("button", "Show more"));
    expect(loaders.moreFound).toHaveBeenCalledWith("lease", "messages", "relevant", 2);
    expect(rows()).toHaveLength(3);
    expect(document.activeElement).toBe(rows()[2]!.querySelector("a"));
    expect(named("button", "Show more")).toBeUndefined();
  });

  it("reads another tab when it's opened, and says so in the address", async () => {
    await show(screen("lease", found({ counts: { messages: 0, files: 1, channels: 0, people: 0 } })));
    expect(document.body.textContent).toContain("No messages match.");
    loaders.moreFound.mockResolvedValue({
      ok: true,
      data: {
        state: "found",
        found: found({
          counts: { messages: 0, files: 1, channels: 0, people: 0 },
          files: [{ id: "f", name: "lease.pdf", mime: "application/pdf", size: 2048, width: null, height: null, marks: [[0, 5]], messageId: "m1", channelId: "c2", where: "Rachel Torres", by: "Rachel Torres", at: "2026-12-22T15:00:00.000Z" }],
        }),
      },
    });
    const files = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "Files1")!;
    await act(async () => void files.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    expect(loaders.moreFound).toHaveBeenCalledWith("lease", "files", "relevant", 0);
    expect(location.search).toBe("?q=lease&tab=files");
    expect(rows()[0]!.textContent).toContain("lease.pdfRachel Torres in messages with Rachel Torres, 10:00 AM, 2 KB");
    expect([...rows()[0]!.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["/api/messages/files/f", "/messages/c2?m=m1"]);
  });

  it("comes back to the tab it was left on, whichever the page was read for", async () => {
    const counts = { messages: 1, files: 1, channels: 0, people: 0 };
    const first = found({ counts, messages: [message("m1")] });
    const files = { ok: true, data: { state: "found", found: found({ counts }) } };
    const chosen = () => document.querySelector('[role="tab"][aria-selected="true"]')!.textContent;
    await show(screen("lease", first));
    loaders.moreFound.mockResolvedValue(files);
    await act(async () => void [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent!.startsWith("Files"))!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    await show(<p>What was found, opened</p>);
    loaders.moreFound.mockClear();
    await show(screen("lease", first));
    await settled();
    expect(chosen()).toMatch(/^Files/);
    expect(loaders.moreFound).toHaveBeenCalledWith("lease", "files", "relevant", 0);
    // Another search is another page.
    await show(screen("rent", first));
    expect(chosen()).toMatch(/^Messages/);
  });

  it("shows what narrows it, each to take away, and names nobody has", async () => {
    await show(screen('lease from:"Rachel Torres" -in:#firm-general has:file', found({ unknown: [{ key: "from", value: "Rachel Torres" }] })));
    expect(document.body.textContent).toContain("No one here is named “Rachel Torres”.");
    const chips = [...document.querySelectorAll<HTMLElement>('button[aria-label^="Remove"]')].map((b) => b.getAttribute("aria-label"));
    expect(chips).toEqual(["Remove From: Rachel Torres", "Remove Not in: #firm-general", "Remove Has a file"]);
    // What isn't said yet can still be.
    expect([...document.querySelectorAll('[role="tabpanel"] button')].map((b) => b.textContent).filter(Boolean)).toEqual(["In", "Date", "Most relevant", "Newest"]);
    await click(named("button", "Remove From: Rachel Torres"));
    expect(router.push).toHaveBeenCalledWith(`/messages/search?${new URLSearchParams({ q: "lease -in:#firm-general has:file" })}`);
  });

  it("looks again when the same search is made", async () => {
    const one = found({ counts: { messages: 1, files: 0, channels: 0, people: 0 }, messages: [message("m1")] });
    await show(screen("lease", one));
    history.replaceState(null, "", "/messages/search?q=lease");
    const change = named("button", "Change the search: lease⌘G");
    expect(change.querySelector("[aria-hidden]:last-child")!.textContent).toBe("⌘G");
    let answer!: (r: unknown) => void;
    loaders.moreFound.mockReturnValue(new Promise((r) => (answer = r)));
    change.focus();
    await click(change);
    await press("Enter");
    expect(router.push).not.toHaveBeenCalled();
    expect(loaders.moreFound).toHaveBeenCalledWith("lease", "messages", "relevant", 0);
    expect(document.querySelector('[role="tabpanel"]')!.textContent).toContain("Searching…");
    await act(async () => answer({ ok: true, data: { state: "found", found: found({ counts: { messages: 2, files: 0, channels: 0, people: 0 }, messages: [message("m2"), message("m1")] }) } }));
    expect(rows()).toHaveLength(2);
    await settled();
    expect(document.activeElement).toBe(change);
  });

  it("leaves what went wrong in one tab there", async () => {
    await show(screen("lease", found({ counts: { messages: 3, files: 0, channels: 0, people: 0 }, messages: [message("m1")], channels: [], people: [] })));
    loaders.moreFound.mockResolvedValue({ ok: false, error: "Couldn't load more. Try again." });
    await click(named("button", "Show more"));
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    loaders.moreFound.mockResolvedValue({ ok: true, data: { state: "found", found: found({ counts: { messages: 3, files: 0, channels: 0, people: 0 } }) } });
    const people = [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent === "People0" || t.textContent === "People")!;
    await act(async () => void people.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(document.body.textContent).toContain("No one by that name.");
  });

  it("puts the newest first when asked", async () => {
    await show(screen("lease", found({ counts: { messages: 1, files: 0, channels: 0, people: 0 }, messages: [message("m1")] })));
    loaders.moreFound.mockResolvedValue({ ok: false, error: "Couldn't load more. Try again." });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent === "Newest")!);
    expect(loaders.moreFound).toHaveBeenCalledWith("lease", "messages", "newest", 0);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("Couldn't load more. Try again.Try again");
    loaders.moreFound.mockResolvedValue({ ok: true, data: { state: "found", found: found({ counts: { messages: 1, files: 0, channels: 0, people: 0 }, messages: [message("m9")] }) } });
    await click(named("button", "Try again"));
    expect(rows()[0]!.textContent).toContain("The lease m9");
    expect(location.search).toBe("?q=lease&sort=newest");
  });
});

describe("an answer from the messages found", () => {
  const asked = vi.fn<(url: string, init: { body: string }) => Promise<Response>>();
  const respond = (body: object, status = 200) => asked.mockResolvedValue(Response.json(body, { status }));
  const answer = (over: Partial<FoundAnswer> = {}): FoundAnswer => ({ reading: { status: "not_said", since: null }, to: "2026-12-22T16:05:00.000Z", read: 2, of: 2, leftOut: { direct: 0, declined: 0 }, ...over });
  const two = found({ counts: { messages: 2, files: 0, channels: 0, people: 0 }, messages: [message("m1"), message("m2")] });
  // Each search is its own: an answer is held by its words for as long as the app is open.
  let n = 0;
  const words = () => `lease ${++n}`;
  const searched = async (text: string, first = two, asker: string | null = "dana") =>
    show(<SearchScreen text={text} tab="messages" sort="relevant" result={{ state: "found", found: first }} timeZone="America/New_York" now="2026-12-22T16:00:00.000Z" asker={asker} />);
  const offer = () => named("button", "Answer from these messages");
  const card = () => document.querySelector("section section")!;
  beforeEach(() => {
    asked.mockReset();
    vi.stubGlobal("fetch", asked);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("is offered where messages were found by words, to someone who can ask", async () => {
    await searched(words());
    expect(offer()).toBeTruthy();
    await searched(words(), two, null);
    expect(offer()).toBeUndefined();
    await searched(words(), found());
    expect(offer()).toBeUndefined();
    await searched("from:sam");
    expect(offer()).toBeUndefined();
  });

  it("asks what was typed, and each point says where it was said and leads there", async () => {
    const text = words();
    const link = { id: "m9", by: "Sam Reyes", at: "Tue, Dec 22, 10:00 AM", text: "The rent is $13,900.", channelId: "c7", where: "#lease-renewal" };
    respond(answer({ reading: { status: "answered", points: [{ text: "The rent is $13,900.", from: [link], unsure: [] }], dropped: 1, since: null }, read: 48, of: 1240, leftOut: { direct: 1, declined: 2 } }));
    await searched(text);
    await click(offer());
    await settled();
    expect(asked.mock.calls[0]![0]).toBe("/api/messages/search-answer");
    expect(JSON.parse(asked.mock.calls[0]![1].body)).toEqual({ text });
    const to = card().querySelector("a")!;
    expect(to.getAttribute("href")).toBe("/messages/c7?m=m9");
    expect(to.textContent).toBe("Go to the message from Sam Reyes in #lease-renewal, Tue, Dec 22, 10:00 AM");
    expect(card().textContent).toContain("Spector read 48 of the 1,240 messages found, the closest matches first.");
    expect(card().textContent).toContain("One is in direct messages, which Spector reads only when it's asked in them.");
    expect(card().textContent).toContain("2 were left out, because they're about a client who declined AI use.");
    expect(card().textContent).toContain("One point was left out");
    expect([...card().querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Dismiss"]);
    await click(named("button", "Dismiss"));
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(offer());
  });

  it("says when they don't answer it, and asks again after it couldn't", async () => {
    await searched(words());
    respond({ error: "Spector is busy. Try again in a minute." }, 503);
    await click(offer());
    await settled();
    expect(card().textContent).toContain("Spector is busy. Try again in a minute.");
    respond(answer());
    await click(named("button", "Try again"));
    await settled();
    expect(card().textContent).toContain("The messages Spector read don't answer that.");
    expect(card().textContent).not.toContain("Spector read 2 of");
    expect(named("button", "Try again")).toBeUndefined();
  });
});
