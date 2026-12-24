// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * The rail's chat rows: a ⋯ on each row opens the same menu as the header (ChatMenu), and Archived, at the bottom,
 * lists archived chats with Unarchive and Delete. The routes are stood in for.
 */

const shell = vi.hoisted(() => ({
  notify: vi.fn(),
  refreshRecent: vi.fn(),
  startChat: vi.fn(),
  nav: { checksOn: false, history: false, chatOn: true },
  recentKey: "",
}));
vi.mock("./shell-context", async (importActual) => ({
  ...(await importActual<typeof import("./shell-context")>()),
  useShell: () => shell,
}));
vi.mock("../viewer", () => ({ useViewerOrNull: () => ({ id: "me" }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { ArchivedChats, ChatRow } = await import("./rail-recent");
const { ShellContext } = await import("./shell-context");

const ARCHIVED = [{ id: "a1", title: "Old lease question", updatedAt: "2026-11-01T10:00:00Z", archived: true, owned: true }];
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  void init;
  if (url.startsWith("/api/chats?") && url.includes("archived=1")) return Response.json({ chats: ARCHIVED });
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
  shell.startChat.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const settle = () => act(async () => await new Promise((r) => setTimeout(r, 0)));
async function mount(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext.Provider value={shell as unknown as React.ContextType<typeof ShellContext>}>
        <TooltipProvider>{node}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
  await settle();
  return host;
}
const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].map((el) => el.textContent?.trim());
const item = (name: string) => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((el) => el.textContent?.trim() === name)!;
async function openMenu(label: string) {
  const btn = document.querySelector<HTMLButtonElement>(`button[aria-label='${label}']`)!;
  act(() => {
    btn.focus();
    btn.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await settle();
}

describe("a chat row's ⋯ menu", () => {
  const chat = { id: "c1", title: "Lease notice", updatedAt: "2026-12-08T10:00:00Z", owned: true };

  it("is hidden until the row is hovered or focused, and offers the header's actions", async () => {
    await mount(
      <ul>
        <ChatRow chat={chat} current={false} />
      </ul>,
    );
    const btn = document.querySelector<HTMLButtonElement>("button[aria-label='Options for Lease notice']")!;
    expect(btn.className).toMatch(/opacity-0/);
    expect(btn.className).toMatch(/group-hover\/chat:opacity-100/);
    expect(btn.className).toMatch(/focus-visible:opacity-100/);
    await openMenu("Options for Lease notice");
    expect(items()).toEqual(["Pin", "Rename", "Add to matter", "Share", "Archive", "Delete"]);
  });

  it("pins from the row, and renames the row in place", async () => {
    await mount(
      <ul>
        <ChatRow chat={chat} current={false} />
      </ul>,
    );
    await openMenu("Options for Lease notice");
    act(() => item("Pin").click());
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ pinned: true }) }));
    expect(shell.refreshRecent).toHaveBeenCalled();

    await openMenu("Options for Lease notice");
    act(() => item("Rename").click());
    await settle();
    const input = document.querySelector<HTMLInputElement>("input[aria-label='Chat name']")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Notice period");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/c1", expect.objectContaining({ body: JSON.stringify({ title: "Notice period" }) }));
    expect(document.querySelector("a[href='/chats/c1']")!.textContent).toContain("Notice period");
  });

  it("deleting the chat on screen asks first, then starts a new chat", async () => {
    await mount(
      <ul>
        <ChatRow chat={chat} current />
      </ul>,
    );
    await openMenu("Options for Lease notice");
    act(() => item("Delete").click());
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === "Delete")!;
    act(() => confirm.click());
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("/api/chats/c1", expect.objectContaining({ method: "DELETE" }));
    expect(shell.startChat).toHaveBeenCalled();
  });
});

describe("Archived in the rail", () => {
  it("is collapsed and fetches nothing until opened, then lists archived chats", async () => {
    await mount(<ArchivedChats pathname="/dashboard" />);
    const toggle = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Archived")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => toggle.click());
    await settle();
    await settle();
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("archived=1"), expect.anything());
    expect(document.querySelector("ul[aria-label='Archived chats']")!.textContent).toContain("Old lease question");
  });

  it("an archived chat's menu is Unarchive and Delete, and Unarchive restores it", async () => {
    await mount(<ArchivedChats pathname="/dashboard" />);
    act(() => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Archived")!.click());
    await settle();
    await settle();
    await openMenu("Options for Old lease question");
    expect(items()).toEqual(["Unarchive", "Delete"]);
    act(() => item("Unarchive").click());
    await settle();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/chats/a1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ archived: false }) }));
  });
});
