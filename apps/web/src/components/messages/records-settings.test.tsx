// @vitest-environment jsdom
import type { RetentionScope } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { HeldMatter } from "@/server/messages/holds";
import type { Limit } from "@/server/messages/retention";

/* Settings, Messages: how long messages are kept, and the matters on legal hold. */

const records = { previewLimit: vi.fn(), setLimit: vi.fn(), loadMatterRecords: vi.fn(), placeHold: vi.fn(), releaseHold: vi.fn() };
vi.mock("@/server/messages/records-actions", () => records);
vi.mock("@/components/viewer", () => ({ useViewer: () => ({ firm: { timezone: "America/New_York" } }) }));
const shell = { notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const router = { refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", () => ({ default: (p: React.ComponentProps<"a">) => <a {...p} /> }));

const { RecordsSettings } = await import("./records-settings");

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

const limit = (scope: RetentionScope, days: number | null = null, startsAt = "2026-12-24T12:00:00.000Z"): Limit =>
  days === null ? { scope, days, startsAt: null, setAt: null, setBy: null } : { scope, days, startsAt, setAt: "2026-12-23T12:00:00.000Z", setBy: "Dana Okafor" };
const forever = [limit("records"), limit("public"), limit("private"), limit("direct")];
const bell: HeldMatter = { matterId: "m", matter: "Bell dispute", number: "2026-014", reason: "Litigation expected with the landlord", placedAt: "2026-12-20T15:00:00.000Z", placedBy: "Dana Okafor" };
let root: Root;
const show = ({ limits = forever, holds = [] as HeldMatter[], manage = true } = {}) =>
  act(async () => root.render(<RecordsSettings limits={limits} holds={holds} manage={manage} timeZone="America/New_York" now="2026-12-25T12:00:00.000Z" />));
const picker = (scope: string) => document.querySelector<HTMLElement>(`[role="combobox"][aria-label="How long ${scope} are kept"]`)!;
const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const choose = async (scope: string, length: string) => {
  await key(picker(scope), "Enter");
  await key([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === length)!, "Enter");
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const click = (name: string) => act(async () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!.click());

beforeEach(() => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.resetAllMocks();
});

describe("how long messages are kept", () => {
  it("asks before a limit, with what it would delete, and sets it", async () => {
    records.previewLimit.mockResolvedValue({ ok: true, data: { messages: 1204, conversations: 1, held: 38 } });
    records.setLimit.mockResolvedValue({ ok: true, data: [limit("records", 90, "2026-12-26T12:00:00.000Z"), ...forever.slice(1)] });
    await show();
    expect(picker("messages in client and matter channels").textContent).toBe("Forever");
    await choose("messages in client and matter channels", "90 days");
    expect(records.previewLimit).toHaveBeenCalledWith("records", 90);
    expect(dialog()!.textContent).toContain("Delete messages in client and matter channels after 90 days?");
    expect(dialog()!.textContent).toContain("1,204 messages in 1 conversation are past that now.");
    expect(dialog()!.textContent).toContain("38 more messages past it stay, on legal hold.");
    expect(records.setLimit).not.toHaveBeenCalled();
    // Nothing changes until it's confirmed.
    expect(picker("messages in client and matter channels").textContent).toBe("Forever");
    await click("Delete after 90 days");
    expect(records.setLimit).toHaveBeenCalledWith("records", 90);
    expect(dialog()).toBeNull();
    expect(picker("messages in client and matter channels").textContent).toBe("90 days");
    expect(document.body.textContent).toContain("Set by Dana Okafor on Dec 23, and starts on Dec 26.");
    expect(shell.notify).toHaveBeenCalledWith("Messages in client and matter channels are deleted after 90 days");
  });

  it("keeps them longer at once", async () => {
    records.setLimit.mockResolvedValue({ ok: true, data: forever });
    await show({ limits: [...forever.slice(0, 3), limit("direct", 30)] });
    await choose("direct messages", "Forever");
    expect(records.previewLimit).not.toHaveBeenCalled();
    expect(records.setLimit).toHaveBeenCalledWith("direct", null);
    expect(shell.notify).toHaveBeenCalledWith("Direct messages are kept forever");
  });

  it("says so when it couldn't be counted or set, and changes nothing", async () => {
    records.previewLimit.mockRejectedValueOnce(new Error("offline"));
    await show();
    await choose("direct messages", "1 year");
    expect(dialog()!.textContent).toContain("You're offline.");
    const confirm = [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === "Delete after 1 year")!;
    expect(confirm.disabled).toBe(true);
    records.previewLimit.mockResolvedValue({ ok: true, data: { messages: 0, conversations: 0, held: 0 } });
    await click("Try again");
    expect(dialog()!.textContent).toContain("Nothing is past that yet.");
    records.setLimit.mockResolvedValue({ ok: false, error: "Only an owner or admin can change how long messages are kept." });
    await click("Delete after 1 year");
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe("Only an owner or admin can change how long messages are kept.");
    expect(picker("direct messages").textContent).toBe("Forever");
  });

  it("shows a limit that isn't in the list", async () => {
    await show({ limits: [...forever.slice(0, 3), limit("direct", 45)] });
    expect(picker("direct messages").textContent).toBe("45 days");
  });

  it("is only read by anyone who isn't an owner or admin", async () => {
    await show({ limits: [limit("records", 90), ...forever.slice(1)], manage: false });
    expect(document.querySelector('[role="combobox"]')).toBeNull();
    expect([...document.querySelectorAll("section:first-of-type li")].map((li) => li.lastElementChild!.textContent)).toEqual(["90 days", "Forever", "Forever", "Forever"]);
    expect(document.body.textContent).toContain("Only owners and admins can change these.");
  });
});

describe("the matters on legal hold", () => {
  it("are listed with why, and released from there", async () => {
    records.loadMatterRecords.mockResolvedValue({ ok: true, data: { name: "Bell dispute", hold: bell, channel: null } });
    records.releaseHold.mockResolvedValue({ ok: true, data: [] });
    await show({ holds: [bell] });
    expect(document.querySelector('a[href="/matters/m"]')!.textContent).toBe("Bell dispute");
    expect(document.body.textContent).toContain("Litigation expected with the landlordDana Okafor, Dec 20");
    await click("Manage the legal hold on Bell dispute");
    await click("Release hold");
    await click("Release hold");
    expect(records.releaseHold).toHaveBeenCalledWith("m");
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("aren't managed by anyone else", async () => {
    await show({ holds: [bell], manage: false });
    expect(document.querySelector("button")).toBeNull();
  });
});
