// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/viewer";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
}));
const openShortcuts = vi.hoisted(() => vi.fn());
vi.mock("./shell-context", () => ({ useShell: () => ({ startChat: () => {}, openShortcuts }) }));

const { CommandPalette } = await import("./command-palette");
const { ViewerProvider } = await import("../viewer");

/*
 * ⌘K searches Documents through the server for a signed-in member only: a visitor has no documents, and the
 * search would be sent to sign in (a redirect the fetch follows, rendering the sign-in page on each pause).
 */

const MEMBER: Viewer = {
  id: "u-dana",
  name: "Dana Okafor",
  email: "dana@example.com",
  title: null,
  firm: { id: "f1", name: "Marrow & Lisle LLP", timezone: "America/New_York" },
  role: "owner",
  roleLabel: "Owner",
  otherWorkspaces: [],
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
const fetchMock = vi.fn();

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function typeInto(viewer: Viewer | null, text: string) {
  vi.useFakeTimers();
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify({ docs: [] }), { headers: { "content-type": "application/json" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <ViewerProvider viewer={Promise.resolve(viewer)}>
        <CommandPalette open onOpenChange={() => {}} />
      </ViewerProvider>,
    ),
  );
  const input = document.querySelector<HTMLInputElement>("input")!;
  expect(input).not.toBeNull();
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
}

describe("the command palette's Documents search", () => {
  it("is sent for a signed-in member", async () => {
    await typeInto(MEMBER, "lease");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/docs/search");
  });

  it("is not sent for a visitor", async () => {
    await typeInto(null, "lease");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the command palette's actions", () => {
  it("offers Keyboard shortcuts, which opens the sheet", async () => {
    await typeInto(MEMBER, "shortcuts");
    const option = [...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Keyboard shortcuts")) as HTMLElement | undefined;
    expect(option).toBeDefined();
    act(() => option!.click());
    expect(openShortcuts).toHaveBeenCalledTimes(1);
  });

  it("offers Help, which opens beside the work", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    await typeInto(MEMBER, "help");
    const option = [...document.querySelectorAll("[role=option]")].find((o) => o.textContent?.includes("Help: how do I")) as HTMLElement | undefined;
    expect(option).toBeDefined();
    act(() => option!.click());
    expect(open).toHaveBeenCalledExactlyOnceWith("/help", "_blank", "noopener");
    open.mockRestore();
  });
});
