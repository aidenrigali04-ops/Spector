// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { ChatBar, type ChatMenuChat } from "./chat-menu";
import { TOP_BAR_ACTIONS, TOP_BAR_CRUMBS } from "./top-bar-crumbs";

/*
 * The chat's header menu: what the owner and a member it was shared with may do, and the requests each choice
 * sends. The routes are stood in for (lib/chat-menu-routes.test.ts runs the real ones against the database).
 */

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  void url;
  void init;
  return new Response(null, { status: 204 });
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

let root: Root | undefined;
beforeEach(() => {
  fetchMock.mockClear();
  push.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const OWN: ChatMenuChat = { id: "c1", title: "Lease notice", owned: true, pinned: false, archived: false, matter: null };

const settle = () => act(async () => await new Promise((r) => setTimeout(r, 0)));

async function mount(chat: ChatMenuChat) {
  // The shell's top bar, as the portals find it.
  document.body.innerHTML = `<ol id="${TOP_BAR_CRUMBS}"></ol><div id="${TOP_BAR_ACTIONS}"></div><div id="host"></div>`;
  root = createRoot(document.getElementById("host")!);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ChatBar chat={chat} />
      </TooltipProvider>,
    ),
  );
  await settle();
}

const trigger = () => document.querySelector<HTMLButtonElement>("button[aria-label$='chat options']")!;
const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
const item = (name: string) => items().find((el) => el.textContent?.trim() === name)!;
async function openMenu() {
  act(() => {
    trigger().focus();
    trigger().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}
async function choose(name: string) {
  act(() => item(name).click());
  await settle();
}

describe("the chat's header menu", () => {
  it("shows the title with its menu, and Share beside it, in the top bar", async () => {
    await mount(OWN);
    expect(document.getElementById(TOP_BAR_CRUMBS)!.textContent).toContain("Lease notice");
    expect(document.getElementById(TOP_BAR_ACTIONS)!.textContent).toContain("Share");
  });

  it("offers the owner every action, Delete last and in red", async () => {
    await mount(OWN);
    await openMenu();
    expect(items().map((el) => el.textContent?.trim())).toEqual(["Pin", "Rename", "Add to matter", "Share", "Archive", "Delete"]);
    expect(item("Delete").className).toContain("text-danger");
  });

  it("closes on Escape", async () => {
    await mount(OWN);
    await openMenu();
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(items()).toHaveLength(0);
  });

  it("pins and archives with one PATCH each", async () => {
    await mount(OWN);
    await openMenu();
    await choose("Pin");
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ pinned: true }) }));
    await openMenu();
    expect(item("Unpin")).toBeTruthy();
    await choose("Archive");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/c1", expect.objectContaining({ body: JSON.stringify({ archived: true }) }));
  });

  it("renames in place: Enter saves, Escape leaves the title as it was", async () => {
    await mount(OWN);
    await openMenu();
    await choose("Rename");
    const input = document.querySelector<HTMLInputElement>("input[aria-label='Chat name']")!;
    expect(input).toBeTruthy();
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "Notice period");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c1", expect.objectContaining({ body: JSON.stringify({ title: "Notice period" }) }));
    expect(document.getElementById(TOP_BAR_CRUMBS)!.textContent).toContain("Notice period");
  });

  it("asks before deleting, and deletes only once confirmed", async () => {
    await mount(OWN);
    await openMenu();
    await choose("Delete");
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Delete this chat?");
    expect(fetchMock).not.toHaveBeenCalled();
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Delete")!;
    act(() => confirm.click());
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c1", expect.objectContaining({ method: "DELETE" }));
    expect(push).toHaveBeenCalledWith("/dashboard");
  });

  it("can't add a filed chat to another matter", async () => {
    await mount({ ...OWN, matter: { id: "m1", name: "Bellhaven lease renewal" } });
    await openMenu();
    expect(item("On Bellhaven lease renewal").getAttribute("aria-disabled")).toBe("true");
  });

  it("a chat shared with the member is read-only: Pin and Archive only, no Share", async () => {
    await mount({ ...OWN, owned: false, sharedBy: "Sam Reyes" });
    expect(document.getElementById(TOP_BAR_ACTIONS)!.textContent).not.toContain("Share");
    await openMenu();
    expect(items().map((el) => el.textContent?.trim())).toEqual(["Pin", "Archive"]);
    expect(document.querySelector("[role=menu]")!.textContent).toContain("Shared by Sam Reyes. Read only.");
  });

  it("Share lists the firm's people and saves exactly the chosen shares", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/shares") && !init?.method)
        return Response.json({ firm: false, members: [], people: [{ id: "p1", name: "Priya Natarajan", email: "priya@example.com" }] });
      return new Response(null, { status: 204 });
    });
    await mount(OWN);
    const share = [...document.querySelectorAll<HTMLButtonElement>(`#${TOP_BAR_ACTIONS} button`)].find((b) => b.textContent?.includes("Share"))!;
    act(() => share.click());
    await settle();
    await settle();
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).toContain("Everyone at the firm");
    expect(dialog.textContent).toContain("Priya Natarajan");
    expect(dialog.textContent).not.toMatch(/link/i);
    const priyaBox = [...dialog.querySelectorAll<HTMLButtonElement>("ul[aria-label='People'] button[role=checkbox]")][0]!;
    act(() => priyaBox.click());
    const save = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Save")!;
    act(() => save.click());
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/c1/shares", expect.objectContaining({ method: "PUT", body: JSON.stringify({ firm: false, members: ["p1"] }) }));
  });

  it("leaves out someone no longer at the firm, so saving still works", async () => {
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/shares") && !init?.method)
        return Response.json({ firm: false, members: ["gone", "p1"], people: [{ id: "p1", name: "Priya Natarajan", email: "priya@example.com" }] });
      return new Response(null, { status: 204 });
    });
    await mount(OWN);
    const share = [...document.querySelectorAll<HTMLButtonElement>(`#${TOP_BAR_ACTIONS} button`)].find((b) => b.textContent?.includes("Share"))!;
    act(() => share.click());
    await settle();
    await settle();
    const save = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Save")!;
    act(() => save.click());
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/c1/shares", expect.objectContaining({ method: "PUT", body: JSON.stringify({ firm: false, members: ["p1"] }) }));
  });

  it("says why a chat about a matter they can only look at isn't shared, and ends the shares it had", async () => {
    let members: string[] = [];
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/shares") && !init?.method)
        return Response.json({ firm: false, members, people: [{ id: "p1", name: "Priya Natarajan", email: "priya@example.com" }], viewOnly: true });
      return new Response(null, { status: 204 });
    });
    const open = async () => {
      const share = [...document.querySelectorAll<HTMLButtonElement>(`#${TOP_BAR_ACTIONS} button`)].find((b) => b.textContent?.includes("Share"))!;
      act(() => share.click());
      await settle();
      await settle();
      return document.querySelector<HTMLElement>("[role=dialog]")!;
    };
    const named = (dialog: HTMLElement, name: string) => [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === name);
    await mount(OWN);
    let dialog = await open();
    expect(dialog.textContent).toContain("You can view this matter, not work on it, so you can't share chats about it.");
    expect(dialog.querySelector("[role=checkbox]")).toBeNull();
    expect([named(dialog, "Save"), named(dialog, "Stop sharing")]).toEqual([undefined, undefined]);
    act(() => named(dialog, "Close")!.click());
    await settle();
    members = ["p1"];
    dialog = await open();
    act(() => named(dialog, "Stop sharing")!.click());
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/c1/shares", expect.objectContaining({ method: "PUT", body: JSON.stringify({ firm: false, members: [] }) }));
  });
});
