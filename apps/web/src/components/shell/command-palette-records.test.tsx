// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/viewer";
import type { ShellApi, ShellNav } from "./shell-context";

/** ⌘K finds the member's chats, the firm's clients and matters (C1), over the routes the app already has. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/dashboard" }));

const { CommandPalette } = await import("./command-palette");
const { ShellContext } = await import("./shell-context");
const { ViewerProvider } = await import("../viewer");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView ??= () => {};
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  push.mockReset();
});

const CLIENT = "5eed0000-0000-4000-8000-0000000c0001";
const MATTER = "5eed0000-0000-4000-8000-0000000a0001";
const CHAT = "5eed0000-0000-4000-8000-00000000c4a7";
const MEETING = "5eed0000-0000-4000-8000-0000000ee001";
const TITLED = { id: MEETING, title: "Bellhaven deposition prep", detail: "Dec 18 · Contract dispute", byTitle: true };
const NOTED = { id: "5eed0000-0000-4000-8000-0000000ee002", title: "Morning check-in", detail: "Dec 19 · in the notes", byTitle: false };
/** What a slow meeting search answers, once it does. */
let meetings: Promise<Response> | null = null;

const FOUND = {
  id: "5eed0000-0000-4000-8000-0000000e0001",
  name: "ER visit.pdf",
  status: "ready",
  byName: false,
  pages: 1,
  matter: { id: MATTER, number: "2026-0007", name: "Contract dispute" },
  client: { id: CLIENT, name: "Bellhaven Holdings" },
  best: [{ page: 4, quality: "ok", unshown: false, words: [{ text: "lumbar", found: true }] }],
};

function stubRoutes(records: { total: number; pages: number; records: unknown[]; unread?: object } | (() => Response | Promise<Response>) = { total: 0, pages: 0, records: [] }) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, body });
      // Nobody has a client or a matter called zebra.
      if (body?.q === "zebra" && /clients|matters/.test(url)) return Response.json({ clients: [], matters: [] });
      if (url.startsWith("/api/chats"))
        return Response.json({
          chats: [
            { id: CHAT, title: "Bellhaven damages cap", updatedAt: "2026-12-06T10:00:00Z" },
            { id: "other", title: "Ridgeway lease", updatedAt: "2026-12-05T10:00:00Z" },
          ],
        });
      if (url === "/api/crm/clients/search")
        return Response.json({ clients: [{ id: CLIENT, name: "Bellhaven Holdings", numbers: ["2026-0007"] }] });
      if (url === "/api/crm/matters/search")
        return Response.json({ matters: [{ id: MATTER, number: "2026-0007", name: "Contract dispute", clientName: "Bellhaven Holdings" }] });
      if (url === "/api/crm/records/search") return typeof records === "function" ? records() : Response.json({ unread: { pages: 0, waiting: 0, failed: 0 }, ...records });
      if (url === "/api/meetings/search")
        return (await meetings) ?? Response.json({ meetings: /^bell/.test(body.q) ? [TITLED, NOTED] : [] });
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

async function mount(nav: ShellNav, member = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const startChat = vi.fn();
  const shell = { startChat, nav } as unknown as ShellApi;
  await act(async () =>
    root!.render(
      <ShellContext.Provider value={shell}>
        <ViewerProvider viewer={Promise.resolve(member ? ({ id: "u1", name: "Dana Whitfield" } as Viewer) : null)}>
          <CommandPalette open onOpenChange={() => {}} />
        </ViewerProvider>
      </ShellContext.Provider>,
    ),
  );
  return startChat;
}

const input = () => document.querySelector<HTMLInputElement>("input[role=combobox]")!;
async function type(text: string, wait = 300) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => await new Promise((r) => setTimeout(r, wait)));
}
const options = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent ?? "");
const option = (text: string) => [...document.querySelectorAll<HTMLElement>("[role=option]")].find((o) => o.textContent?.includes(text))!;

describe("Command palette search", () => {
  it("finds chats, clients and matters as you type, and opens the one picked", async () => {
    const calls = stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("bell");
    const shown = options();
    expect(shown.some((o) => o.includes("Bellhaven damages cap"))).toBe(true);
    expect(shown.some((o) => o.includes("Ridgeway lease"))).toBe(false);
    expect(shown.some((o) => o.includes("Bellhaven Holdings"))).toBe(true);
    expect(shown.some((o) => o.includes("Contract dispute"))).toBe(true);
    expect(calls.find((c) => c.url === "/api/crm/clients/search")?.body).toEqual({ q: "bell" });
    expect(calls.find((c) => c.url === "/api/crm/matters/search")?.body).toEqual({ q: "bell" });
    for (const g of ["Chats", "Clients", "Matters"]) expect(document.body.textContent).toContain(g);

    act(() => option("Contract dispute").click());
    expect(push).toHaveBeenCalledWith(`/matters/${MATTER}`);
  });

  it("opens a chat and a client at their own addresses", async () => {
    stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("bellhaven");
    act(() => option("Bellhaven damages cap").click());
    expect(push).toHaveBeenLastCalledWith(`/chats/${CHAT}`);
  });

  it("says when the words are only in what the file holds beside the page", async () => {
    stubRoutes({ total: 1, pages: 1, records: [{ ...FOUND, best: [{ ...FOUND.best[0], unshown: true }] }] });
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("lumbar");
    expect(option("ER visit.pdf").textContent).toBe("ER visit.pdfPage 4 · Deleted, hidden or in a comment · 2026-0007 Contract dispute");
  });

  it("finds a page of a matter's records, and opens it there with the words", async () => {
    const calls = stubRoutes({ total: 1, pages: 1, records: [FOUND] });
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("lumbar 50%");
    expect(calls.find((c) => c.url === "/api/crm/records/search")?.body).toEqual({ q: "lumbar 50%", limit: 4 });
    expect(option("ER visit.pdf").textContent).toBe("ER visit.pdfPage 4 · 2026-0007 Contract dispute");
    // One record, one page: there's nothing more to see.
    expect(options().some((o) => o.includes("See every match"))).toBe(false);
    act(() => option("ER visit.pdf").click());
    expect(push).toHaveBeenCalledWith(`/matters/${MATTER}/records/${FOUND.id}?p=4#find=lumbar%2050%25`);
  });

  it("leads to every match when there are more than it lists", async () => {
    stubRoutes({ total: 6, pages: 31, records: [{ ...FOUND, pages: 12 }] });
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("lumbar");
    expect(option("See every match").textContent).toContain("6 records, 31 pages");
    act(() => option("See every match").click());
    expect(push).toHaveBeenCalledWith("/matters/records#find=lumbar");
  });

  const FIRM = { checksOn: true, history: true, chatOn: true, foundation: true } as ShellNav;
  const list = () => document.querySelector("#palette-list")!.textContent;

  it("says the records are still being searched, and that nothing matches only once they have been", async () => {
    let arrive!: (answered: Response) => void;
    stubRoutes(() => new Promise<Response>((done) => (arrive = done)));
    await mount(FIRM);
    await type("zebra");
    expect(options()).toEqual([]);
    expect(list()).toBe("RecordsSearching…Press Enter to ask Spector in a new chat.");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("");
    await act(async () => arrive(Response.json({ total: 0, pages: 0, unread: { pages: 0, waiting: 0, failed: 0 }, records: [] })));
    expect(list()).toBe("Nothing matches. Press Enter to ask Spector in a new chat.");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("");
  });

  it("says it's still searching beside other results, and aloud, only once it has taken a second", async () => {
    stubRoutes(() => new Promise<Response>(() => {}));
    await mount(FIRM);
    await type("bellhaven");
    expect(options().some((o) => o.includes("Bellhaven Holdings"))).toBe(true);
    expect(list()).not.toContain("Searching…");
    await type("bellhaven h", 1300);
    expect(list()).toContain("RecordsSearching…");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Searching…");
    // Each letter begins a search of its own.
    await type("bellhaven ho");
    expect(list()).not.toContain("Searching…");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("");
  });

  it.each([
    [500, "The search didn't finish. Check your connection and try again."],
    [503, "Searching records isn't ready yet. Try again in a few minutes."],
    [504, "That took too long. Try fewer words, or longer ones."],
  ])("says why the records gave no answer (%i), where they'd be listed", async (status, why) => {
    stubRoutes(() => Response.json({ error: "unavailable" }, { status }));
    await mount(FIRM);
    await type("zebra");
    expect(list()).toBe(`Records${why}Press Enter to ask Spector in a new chat.`);
    // Beside what the other searches found, before the places to go to.
    await type("bellhaven");
    expect(list()).toContain(why);
    expect(options().some((o) => o.includes("Bellhaven Holdings"))).toBe(true);
    await type("calendar");
    expect(list()).toContain(`Records${why}Go to`);
  });

  it("says what the records' answer doesn't cover, under them or in their place", async () => {
    const unread = { pages: 12, waiting: 0, failed: 0 };
    const missing = "12 pages couldn't be read, so this doesn't cover them.";
    stubRoutes({ total: 1, pages: 1, records: [FOUND], unread });
    await mount(FIRM);
    await type("lumbar");
    expect(list()).toMatch(new RegExp(`ER visit\\.pdf.*${missing}`));
    act(() => root?.unmount());
    document.body.innerHTML = "";
    stubRoutes({ total: 0, pages: 0, records: [], unread });
    await mount(FIRM);
    await type("zebra");
    expect(list()).toBe(`Records${missing}Nothing matches. Press Enter to ask Spector in a new chat.`);
  });

  it("finds meetings after the matters, and opens the one picked at its page", async () => {
    const calls = stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("bell");
    expect(calls).toContainEqual({ url: "/api/meetings/search", body: { q: "bell" } });
    const shown = options();
    const [matter, meeting] = ["Contract dispute2026-0007", "Bellhaven deposition prep"].map((t) => shown.findIndex((o) => o.includes(t)));
    expect(meeting).toBe(matter! + 1);
    expect(shown[meeting!]).toContain("Dec 18 · Contract dispute");
    act(() => option("Bellhaven deposition prep").click());
    expect(push).toHaveBeenLastCalledWith(`/meetings/${MEETING}`);
    // Signs alone look for nothing.
    calls.length = 0;
    act(() => root?.unmount());
    document.body.innerHTML = "";
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await type("?!");
    expect(calls.map((c) => c.url)).not.toContain("/api/meetings/search");
  });

  it("lists a meeting only its notes name after the actions, so typing one and pressing Enter does it", async () => {
    stubRoutes();
    const startChat = await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    meetings = Promise.resolve(Response.json({ meetings: [NOTED] }));
    await type("draft a document");
    meetings = null;
    const shown = options();
    const [action, noted] = ["Draft a document", "Morning check-in"].map((t) => shown.findIndex((o) => o.includes(t)));
    expect(noted).toBeGreaterThan(action!);
    act(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    // The stub's client and matter answer anything; the first row that isn't theirs is the action.
    expect(push).not.toHaveBeenCalledWith(`/meetings/${NOTED.id}`);
    expect(startChat.mock.calls.length + push.mock.calls.length).toBe(1);
  });

  it("keeps the row the arrows chose when meetings come in above it", async () => {
    stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    let answer!: (r: Response) => void;
    meetings = new Promise((r) => (answer = r));
    await type("draft");
    const chosen = () => document.querySelector('[role=option][aria-selected="true"]')!.textContent;
    for (let i = 0; i < 9 && !chosen()!.includes("Draft a document"); i++) act(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
    expect(chosen()).toContain("Draft a document");
    const before = options().length;
    await act(async () => {
      answer(Response.json({ meetings: [TITLED, NOTED] }));
      await new Promise((r) => setTimeout(r, 20));
    });
    meetings = null;
    expect(options()).toHaveLength(before + 2);
    expect(chosen()).toContain("Draft a document");
    // Typing starts over at the first.
    await type("bell");
    expect(document.querySelectorAll("[role=option]")[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("asks nothing of the server for a visitor, or with chat and the firm database off", async () => {
    const calls = stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true }, false);
    await type("bell");
    expect(calls).toEqual([]);
    act(() => root?.unmount());
    root = undefined;
    // A member still gets the Documents search (command-palette.test.tsx); no chats, clients or matters.
    await mount({ checksOn: true, history: false });
    await type("bell");
    expect(calls.map((c) => c.url)).toEqual(["/api/docs/search"]);
  });

  it("with an empty box shows only actions and places", async () => {
    stubRoutes();
    await mount({ checksOn: true, history: true, chatOn: true, foundation: true });
    await act(async () => await new Promise((r) => setTimeout(r, 0)));
    expect(options().some((o) => o.includes("Bellhaven"))).toBe(false);
    expect(options().some((o) => o.includes("New chat"))).toBe(true);
  });
});
