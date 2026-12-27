// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { PersonState } from "./live";

/* What someone chooses for Messages: preferences, pausing, desktop notifications, and the rail's menus that lead there. */

const ok = <T,>(data: T) => async () => ({ ok: true, data }) as const;
const PREFS: MessagePrefs = { notify: "mentions", threads: true, previews: true, sort: "name", unreadsOnly: false, shut: [], reading: "newest", announce: true };
const server = {
  mySettings: vi.fn(ok({ prefs: PREFS, quiet: { until: null, awake: null, hours: null } }) as () => Promise<unknown>),
  savePrefs: vi.fn(ok(null) as () => Promise<unknown>),
  saveHours: vi.fn(ok(null) as () => Promise<unknown>),
  pauseNotifications: vi.fn(ok(null) as (at: string | null) => Promise<unknown>),
  setStatus: vi.fn(ok(null)),
  setAway: vi.fn(ok(null)),
};
vi.mock("@/server/messages/sidebar-actions", () => server);
vi.mock("@/server/messages/people-actions", () => server);
vi.mock("next/navigation", () => ({ usePathname: () => "/messages/people", useRouter: () => ({ push: vi.fn() }) }));
const shell = { notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const live = { presence: {} as Record<string, PersonState>, here: "active", reload: vi.fn() };
vi.mock("./live", () => ({ useLive: () => live }));

let permission: NotificationPermission = "default";
const request = vi.fn(async () => (permission = "granted"));
vi.stubGlobal(
  "Notification",
  class {
    static get permission() {
      return permission;
    }
    static requestPermission = request;
  },
);

const { AskProvider, useAsk } = await import("./ask");
const { DesktopCard } = await import("./desktop-card");
const { MessagesRail } = await import("./messages-rail");
const { Preferences } = await import("./preferences");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

const ZONE = "America/New_York";
let root: Root;
const show = (view: React.ReactNode) => act(async () => root.render(<TooltipProvider>{view}</TooltipProvider>));
const all = <E extends HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<E>(selector)];
const text = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
const button = (name: string) => all<HTMLButtonElement>("button").find((b) => text(b) === name)!;
const radio = (name: string) => all('[role="radio"]').find((r) => r.closest("label")!.textContent!.startsWith(name))!;
const toggle = (name: string) => all<HTMLButtonElement>('[role="switch"]').find((s) => s.closest("label")!.textContent!.startsWith(name))!;
const tab = (name: string) => all('[role="tab"]').find((t) => text(t) === name)!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const key = (el: Element, k: string) => act(async () => ((el as HTMLElement).focus(), void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }))));
/** Radix's tabs change as they're pressed. */
const open = (name: string) => act(async () => void tab(name).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 })));
const choose = async (list: string, option: string) => {
  await key(all('[role="combobox"]').find((c) => text(c) === list)!, "Enter");
  await key(all('[role="option"]').find((o) => text(o) === option)!, "Enter");
};
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeEach(() => {
  permission = "default";
  live.presence = {};
  localStorage.clear();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("preferences", () => {
  const preferences = () => show(<Preferences timeZone={ZONE} onClose={() => {}} />);

  it("are the four there are, and nothing else", async () => {
    await preferences();
    expect(all('[role="tab"]').map(text)).toEqual(["Notifications", "Sidebar", "Mark as read", "Accessibility"]);
    await open("Sidebar");
    await click(radio("Latest first"));
    await click(toggle("Show unread conversations only"));
    await open("Mark as read");
    await click(radio("Start where I left off"));
    await open("Accessibility");
    await click(toggle("Read new messages out"));
    expect(server.savePrefs.mock.calls).toEqual([[{ sort: "recent" }], [{ unreadsOnly: true }], [{ reading: "left_off" }], [{ announce: false }]]);
    // The rest of Messages has it at once.
    expect(live.reload).toHaveBeenCalledTimes(4);
    await open("Sidebar");
    expect(radio("Latest first").getAttribute("aria-checked")).toBe("true");
  });

  it("told of nothing, threads are nothing too; a refusal puts it back", async () => {
    await preferences();
    await click(radio("Nothing"));
    expect(server.savePrefs).toHaveBeenCalledWith({ notify: "nothing" });
    expect(toggle("Threads I follow").disabled).toBe(true);
    server.savePrefs.mockResolvedValueOnce({ ok: false, error: "Nothing was saved." });
    await click(radio("All new messages"));
    expect(radio("Nothing").getAttribute("aria-checked")).toBe("true");
    expect(shell.notify).toHaveBeenCalledWith("Nothing was saved.", { tone: "danger" });
  });

  it("hours are on the firm's clocks, and may run into the next day", async () => {
    await preferences();
    await choose("When to notify me", "On weekdays");
    expect(server.saveHours).toHaveBeenLastCalledWith({ days: "weekdays", from: "08:00", to: "18:00" });
    expect(document.body.textContent).toContain("Eastern Time. Outside these hours your notifications are paused");
    const to = all<HTMLInputElement>('input[aria-label="To"]')[0]!;
    // Half typed, it's no time yet.
    await type(to, "");
    expect(server.saveHours).toHaveBeenCalledTimes(1);
    await type(to, "02:00");
    expect(server.saveHours).toHaveBeenLastCalledWith({ days: "weekdays", from: "08:00", to: "02:00" });
    expect(document.body.textContent).toContain("Eastern Time, into the next day.");
    await choose("When to notify me", "At any time");
    expect(server.saveHours).toHaveBeenLastCalledWith(null);
  });

  it("says that you're paused, and until when, and resumes", async () => {
    const until = new Date(Date.now() + 3 * 60 * 60_000).toISOString();
    server.mySettings.mockResolvedValueOnce({ ok: true, data: { prefs: PREFS, quiet: { until, awake: null, hours: null } } });
    await preferences();
    expect(document.body.textContent).toContain("Your notifications are paused until ");
    await click(button("Resume"));
    expect(server.pauseNotifications).toHaveBeenCalledWith(null);
    expect(document.body.textContent).not.toContain("Your notifications are paused");
  });

  it("asks the browser from a click, and says what it answered", async () => {
    await preferences();
    expect(document.body.textContent).toContain("hasn’t been asked yet");
    await click(button("Turn on"));
    expect(request).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("This browser shows them, while Spector is open in it.");
    expect(button("Turn on")).toBeUndefined();
  });

  it("says when they can't be loaded, and tries again", async () => {
    server.mySettings.mockRejectedValueOnce(new Error("offline"));
    await preferences();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("You're offline.");
    await click(button("Try again"));
    expect(radio("Direct messages and mentions").getAttribute("aria-checked")).toBe("true");
  });
});

describe("the card that offers notifications", () => {
  it("is shown once in each browser", async () => {
    const onDone = vi.fn();
    await show(<DesktopCard onDone={onDone} />);
    await click(button("Not now"));
    expect(onDone).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(document.querySelector("section")).toBeNull();
    act(() => root.unmount());
    root = createRoot(document.body.firstElementChild!);
    await show(<DesktopCard onDone={onDone} />);
    expect(document.querySelector("section")).toBeNull();
  });

  it("isn't where they're on, or blocked", async () => {
    for (const p of ["granted", "denied"] as const) {
      permission = p;
      await show(<DesktopCard key={p} onDone={() => {}} />);
      expect(document.querySelector("section")).toBeNull();
    }
    permission = "default";
    await show(<DesktopCard key="default" onDone={() => {}} />);
    await click(button("Turn on"));
    expect(request).toHaveBeenCalledTimes(1);
    expect(document.querySelector("section")).toBeNull();
  });
});

describe("the rail", () => {
  let asked: unknown;
  function Asked() {
    const now = useAsk().asked;
    useEffect(() => void (asked = now));
    return null;
  }
  const rail = (ready = true) =>
    show(
      <AskProvider>
        <MessagesRail me={{ id: "dana", name: "Dana Okafor" }} counts={{ threads: 0, activity: 0, more: false, due: 0, dms: 0 }} ready={ready} timeZone={ZONE} now="2026-12-25T15:00:00Z" />
        <Asked />
      </AskProvider>,
    );
  const openMenu = (name: string | RegExp) => key(all("button").find((b) => (typeof name === "string" ? text(b) === name : name.test(text(b))))!, "Enter");
  const item = (name: string) => all('[role="menuitem"]').find((i) => text(i) === name)!;

  it("has Files, Channels and People under More, and what you can make under Create", async () => {
    await rail();
    await openMenu("More");
    expect(all<HTMLAnchorElement>('a[role="menuitem"]').map((a) => [text(a), a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["Files", "/messages/files", null],
      ["Channels", "/messages/channels", null],
      ["People", "/messages/people", "page"],
    ]);
    await key(document.activeElement!, "Escape");
    await openMenu("Create");
    await click(item("Create a channel"));
    expect(asked).toEqual({ what: "channel" });
  });

  it("pauses your notifications for a while, and takes that back", async () => {
    // The rail's `now` is Dec 25, 15:00 UTC: on the clock too, so a pause ending later that day reads as a time alone.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T15:00:00Z") });
    await rail();
    await openMenu("You: active");
    await click(item("Pause notifications"));
    const times = all('[role="dialog"] ul[aria-label="When"] button');
    expect(times.length).toBeGreaterThan(2);
    await click(times[0]!);
    const at = server.pauseNotifications.mock.lastCall![0]!;
    expect(Date.parse(at)).toBeGreaterThan(Date.now());
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    live.presence = { dana: { state: "active", pausedUntil: "2026-12-25T18:00:00Z" } };
    await rail();
    await openMenu("You: active, notifications paused");
    expect(document.querySelector('[role="menu"]')!.textContent).toContain("Notifications paused until 1:00 PM");
    server.pauseNotifications.mockRejectedValueOnce(new Error("offline"));
    await click(item("Resume notifications"));
    expect(server.pauseNotifications).toHaveBeenLastCalledWith(null);
    expect(shell.notify).toHaveBeenCalledWith("You're offline. Nothing changed.", { tone: "danger" });
  });

  it("before the database is ready, has what it had", async () => {
    await rail(false);
    expect(button("More")).toBeUndefined();
    expect(button("Create")).toBeUndefined();
    await openMenu(/^You/);
    expect(all('[role="menuitem"]').map(text)).toEqual(["Set a status", "Set yourself as away"]);
  });
});
