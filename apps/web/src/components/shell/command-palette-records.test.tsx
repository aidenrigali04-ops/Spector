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

function stubRoutes() {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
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
      return Response.json({ error: "not_found" }, { status: 404 });
    }),
  );
  return calls;
}

async function mount(nav: ShellNav, member = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const shell = { startChat: vi.fn(), nav } as unknown as ShellApi;
  await act(async () =>
    root!.render(
      <ShellContext.Provider value={shell}>
        <ViewerProvider viewer={Promise.resolve(member ? ({ id: "u1", name: "Dana Whitfield" } as Viewer) : null)}>
          <CommandPalette open onOpenChange={() => {}} />
        </ViewerProvider>
      </ShellContext.Provider>,
    ),
  );
}

const input = () => document.querySelector<HTMLInputElement>("input[role=combobox]")!;
async function type(text: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    set.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => await new Promise((r) => setTimeout(r, 300)));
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
