// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MatterRecords } from "@/server/messages/holds";

/* The dialogs behind a matter's Actions: its legal hold, and an export of its messages. */

const records = { loadMatterRecords: vi.fn(), placeHold: vi.fn(), releaseHold: vi.fn() };
vi.mock("@/server/messages/records-actions", () => records);
vi.mock("@/components/viewer", () => ({ useViewer: () => ({ firm: { timezone: "America/New_York" } }) }));
const shell = { notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { LegalHoldDialog } = await import("./legal-hold");
const { ExportMessagesDialog } = await import("./export-dialog");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const matter = (extra: Partial<MatterRecords> = {}) => ({ ok: true, data: { name: "Bell dispute", hold: null, channel: { id: "c", name: "bell-dispute", messages: 1204, files: 1 }, ...extra } });
const hold = { reason: "Litigation expected with the landlord", placedAt: "2026-12-20T15:00:00.000Z", placedBy: "Dana Okafor" };
const onClose = vi.fn();
const onChanged = vi.fn();
let root: Root;
const show = (dialog: React.ReactNode) => act(async () => root.render(dialog));
const text = () => document.querySelector('[role="dialog"]')?.textContent;
const alert = () => document.querySelector('[role="alert"]')?.textContent;
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());

beforeEach(() => {
  records.loadMatterRecords.mockResolvedValue(matter());
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("a legal hold", () => {
  const dialog = <LegalHoldDialog matterId="m" onClose={onClose} onChanged={onChanged} />;
  const why = (value: string) =>
    act(async () => {
      const field = document.querySelector("textarea")!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("is placed with a reason, and says what it covers", async () => {
    await show(dialog);
    expect(text()).toContain("Nothing in #bell-dispute can be deleted until you release the hold");
    expect(text()).toContain("It covers the 1,204 messages and 1 file there now");
    await click("Place hold");
    expect(text()).toContain("Say why, for whoever reads this later.");
    expect(records.placeHold).not.toHaveBeenCalled();

    records.placeHold.mockResolvedValue({ ok: true, data: [] });
    await why("  Litigation expected  ");
    await click("Place hold");
    expect(records.placeHold).toHaveBeenCalledWith("m", "Litigation expected");
    expect(shell.notify).toHaveBeenCalledWith("Bell dispute is on legal hold");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("stays open, with the reason typed, when it can't be placed", async () => {
    await show(dialog);
    await why("Litigation expected");
    records.placeHold.mockResolvedValueOnce({ ok: false, error: "This matter is already on legal hold." });
    await click("Place hold");
    expect(alert()).toBe("This matter is already on legal hold.");
    records.placeHold.mockRejectedValueOnce(new Error("offline"));
    await click("Place hold");
    expect(alert()).toBe("You're offline. Nothing changed.");
    expect(document.querySelector("textarea")!.value).toBe("Litigation expected");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("says why it's there, and asks before it's released", async () => {
    records.loadMatterRecords.mockResolvedValue(matter({ hold }));
    records.releaseHold.mockResolvedValue({ ok: true, data: [] });
    await show(dialog);
    expect(text()).toContain("Bell dispute is on legal hold");
    expect(text()).toContain("Litigation expected with the landlord");
    expect(text()).toMatch(/Dana Okafor, Dec(ember)? 20/);
    await click("Release hold");
    expect(records.releaseHold).not.toHaveBeenCalled();
    expect(text()).toContain("it starts deleting there a day from now");
    await click("Release hold");
    expect(records.releaseHold).toHaveBeenCalledWith("m");
    expect(shell.notify).toHaveBeenCalledWith("The legal hold on Bell dispute was released");
  });

  it("can be asked for again when it didn't load", async () => {
    records.loadMatterRecords.mockRejectedValueOnce(new Error("offline"));
    await show(dialog);
    expect(alert()).toContain("You're offline.");
    await click("Try again");
    expect(text()).toContain("Place a legal hold");
  });
});

describe("an export", () => {
  const dialog = <ExportMessagesDialog matterId="m" onClose={onClose} />;
  /** What the server sends back, and the file the browser is handed. */
  const answer = (res: Partial<Response> & { headers?: Headers }) => {
    const fetching = vi.fn<(address: string, init: RequestInit) => Promise<Partial<Response>>>(async () => res);
    vi.stubGlobal("fetch", fetching);
    return fetching;
  };

  it("saves everything in the channel under the name the server gives it, and says what's in it", async () => {
    const saved: string[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:zip", revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(`${this.href} ${this.download}`);
    });
    const fetching = answer({
      ok: true,
      redirected: false,
      blob: async () => new Blob(["zip"]),
      headers: new Headers({ "Content-Disposition": "attachment; filename*=UTF-8''Bell%20dispute%20messages%202026-12-25.zip", "X-Export-Messages": "1204", "X-Export-Files": "1" }),
    });
    await show(dialog);
    expect(text()).toContain("everything in #bell-dispute: 1,204 messages and 1 file");
    await click("Export");
    expect(fetching).toHaveBeenCalledWith("/api/messages/export/m", expect.objectContaining({ method: "POST" }));
    expect(saved).toEqual(["blob:zip Bell dispute messages 2026-12-25.zip"]);
    expect(shell.notify).toHaveBeenCalledWith("Exported 1,204 messages and 1 file");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says why there's no file, and can be tried again", async () => {
    answer({ ok: false, redirected: false, json: async () => ({ message: "This channel's files come to more than 4 GB, which is more than an export can hold." }) });
    await show(dialog);
    await click("Export");
    expect(alert()).toContain("more than 4 GB");
    answer({ ok: true, redirected: true });
    await click("Export");
    expect(alert()).toBe("Sign in again to export.");
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    await click("Export");
    expect(alert()).toContain("Check your connection");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("is dropped when the dialog is closed", async () => {
    const fetching = answer({ ok: true });
    fetching.mockImplementation((_, init) => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")))));
    await show(dialog);
    await click("Export");
    expect(text()).toContain("Making the file.");
    await show(null);
    expect(fetching.mock.calls[0]![1].signal!.aborted).toBe(true);
    expect(shell.notify).not.toHaveBeenCalled();
  });

  it("isn't offered for a channel nobody has written in", async () => {
    records.loadMatterRecords.mockResolvedValue(matter({ channel: { id: "c", name: "bell-dispute", messages: 0, files: 0 } }));
    await show(dialog);
    expect(text()).toContain("Nothing has been said in this matter’s channel yet.");
    expect(button("Export")).toBeUndefined();
  });
});
