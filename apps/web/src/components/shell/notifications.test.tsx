// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { Notice } from "@/server/notifications";

/*
 * Notifications in the rail (Slice 7, Task 42): the unread count, the panel's Unread and All, a notice that
 * reads itself as it opens, Mark all as read, and the keyboard. The route and the actions are stood in for;
 * server/notifications.test.ts runs the real ones against the database.
 */

const actions = vi.hoisted(() => ({ markRead: vi.fn(), markUnread: vi.fn(), markAllRead: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/notification-actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/components/viewer", () => ({ useViewerOrNull: () => ({ id: "me", firm: { timezone: "America/New_York" } }) }));
vi.mock("next/navigation", () => ({ usePathname: () => "/clients" }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest} onClick={(e) => (rest.onClick?.(e), e.preventDefault())}>
      {children}
    </a>
  ),
}));

const { NotificationsRow } = await import("./notifications");

const notice = (n: Partial<Notice> & Pick<Notice, "ids" | "kind">): Notice => ({
  count: 1,
  object: "matter",
  recordId: "m1",
  recordName: "Bellhaven contract dispute",
  actorName: "Sam Reyes",
  activity: null,
  task: null,
  stage: null,
  at: "2026-12-08T14:55:00.123456+00:00",
  read: false,
  href: "/matters/m1",
  ...n,
});
const MENTION = notice({ ids: ["n1"], kind: "mention", activity: { kind: "note", excerpt: "@Dana Okafor can you review the draft before Friday?" } });
const BULK = notice({
  ids: ["n2", "n3"],
  kind: "assigned",
  count: 2,
  object: "client",
  recordId: null,
  recordName: null,
  actorName: "Dana Okafor",
  at: "2026-12-08T13:00:00+00:00",
  href: "/clients?view=mine",
});
const STAGE = notice({
  ids: ["n4"],
  kind: "stage",
  recordId: "m2",
  recordName: "Bellhaven lease renewal",
  actorName: "Priya Natarajan",
  stage: "Engagement",
  at: "2026-12-07T15:00:00+00:00",
  read: true,
  href: "/matters/m2",
});

/** What the route answers, by address. */
let unread = 2;
const fetchMock = vi.fn(async (url: string) => {
  const tab = new URL(url, "http://localhost").searchParams.get("tab");
  const body =
    tab === "unread" ? { notices: [MENTION, BULK], more: false, unread } : tab === "all" ? { notices: [MENTION, BULK, STAGE], more: false, unread } : { unread };
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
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
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
  unread = 2;
  vi.stubGlobal("fetch", fetchMock);
  actions.markRead.mockResolvedValue({ ok: true });
  actions.markAllRead.mockResolvedValue({ ok: true });
});
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
async function render(narrow = false) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <NotificationsRow narrow={narrow} />
      </TooltipProvider>,
    ),
  );
  await settle();
  await settle();
  return host;
}
const row = () => document.querySelector<HTMLButtonElement>("button[aria-label^='Notifications']")!;
const click = async (el: HTMLElement) => {
  act(() => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    el.click();
  });
  await settle();
  await settle();
};
const panel = () => document.querySelector<HTMLElement>("[role=dialog][aria-label='Notifications']");
const items = () => [...(panel()?.querySelectorAll<HTMLAnchorElement>("li a") ?? [])];
const byText = (text: string) => [...document.querySelectorAll<HTMLElement>("button, [role=radio]")].find((b) => b.textContent?.trim().startsWith(text))!;

describe("Notifications in the rail", () => {
  it("shows how many notices are unread, as 99+ past 99", async () => {
    await render();
    expect(row().getAttribute("aria-label")).toBe("Notifications, 2 unread");
    expect(row().textContent).toContain("2");
    unread = 120;
    act(() => window.dispatchEvent(new Event("focus")));
    await settle();
    await settle();
    expect(row().textContent).toContain("99+");
  });

  it("opens on Unread with each notice in words, and All shows the read ones too", async () => {
    await render();
    await click(row());
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications?tab=unread", expect.anything());
    expect(items().map((a) => a.textContent)).toEqual([
      expect.stringContaining("Sam Reyes mentioned you in a note on Bellhaven contract dispute"),
      expect.stringContaining("Dana Okafor made you responsible for 2 clients"),
    ]);
    expect(items()[0]!.textContent).toContain("@Dana Okafor can you review the draft before Friday?");
    expect(items()[0]!.getAttribute("href")).toBe("/matters/m1");

    await click(byText("All"));
    expect(fetchMock).toHaveBeenCalledWith("/api/notifications?tab=all", expect.anything());
    expect(items()).toHaveLength(3);
    expect(items()[2]!.textContent).toContain("Priya Natarajan moved Bellhaven lease renewal to Engagement");
  });

  it("opening a notice reads it, and the count drops", async () => {
    await render();
    await click(row());
    await click(items()[1]!);
    expect(actions.markRead).toHaveBeenCalledWith(["n2", "n3"]);
    expect(row().getAttribute("aria-label")).toBe("Notifications, 1 unread");
  });

  it("puts a notice back and says so when it couldn't be marked read", async () => {
    actions.markRead.mockResolvedValue({ ok: false });
    await render();
    await click(row());
    await click(items()[0]!);
    expect(notify).toHaveBeenCalledWith("Couldn't mark it read. Try again.");
    expect(row().getAttribute("aria-label")).toBe("Notifications, 2 unread");
  });

  it("Mark all as read reads up to the newest notice shown", async () => {
    await render();
    await click(row());
    await click(byText("Mark all as read"));
    expect(actions.markAllRead).toHaveBeenCalledWith({ through: MENTION.at });
    expect(items()).toEqual([]);
    expect(panel()!.textContent).toContain("You're all caught up.");
    expect(row().getAttribute("aria-label")).toBe("Notifications");
  });

  it("moves through the notices with the arrow keys", async () => {
    await render();
    await click(row());
    act(() => items()[0]!.focus());
    act(() => {
      items()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    expect(document.activeElement).toBe(items()[1]);
    act(() => {
      items()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    });
    expect(document.activeElement).toBe(items()[0]);
  });
});
