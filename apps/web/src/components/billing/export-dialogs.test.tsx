// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LedesSetup } from "@/server/billing/exports";

/** The export dialogs (M5, Slice 5b): what each asks for, what it says first, and what it hands the browser. */

const exportBilling = vi.fn();
const exportLedes = vi.fn();
vi.mock("@/app/(paper)/(app)/invoices/export-actions", () => ({ exportBilling: (...a: unknown[]) => exportBilling(...a), exportLedes: (...a: unknown[]) => exportLedes(...a) }));
const saveFile = vi.fn();
vi.mock("@/lib/save-file", () => ({ saveFile: (...a: unknown[]) => saveFile(...a) }));
const notify = vi.fn();
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { ExportButton } = await import("./export-dialog");
const { LedesDialog } = await import("./ledes-dialog");

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (node: React.ReactNode) => act(() => root.render(node));
const text = () => document.body.textContent ?? "";
const dialog = () => document.querySelector("[role=dialog]");
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent === name);
const click = (el: Element | null | undefined) =>
  act(async () => {
    if (!el) throw new Error("nothing to click");
    (el as HTMLElement).click();
  });
const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label));
  return found ? (document.getElementById(found.htmlFor) as HTMLInputElement | null) : null;
};
const type = (input: HTMLInputElement | null, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input!.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("Export on a list", () => {
  it("takes the invoices as filtered, on every page", async () => {
    exportBilling.mockResolvedValue({ ok: true, name: "Invoices.csv", count: 1, content: "x" });
    render(<ExportButton of={{ list: "invoices", params: "tab=draft", count: 40 }} />);
    await click(button("Export"));
    expect(text()).toContain("The 40 invoices this list shows, on every page, in its order.");
    expect(field("From")).toBeNull();
    await click(button("Export", dialog()!));
    expect(exportBilling).toHaveBeenCalledWith({ list: "invoices", format: "csv", params: "tab=draft" });
    expect(saveFile).toHaveBeenCalledWith("Invoices.csv", "x", "text/csv;charset=utf-8");
    expect(notify).toHaveBeenCalledWith("Exported 1 invoice");
    expect(dialog()).toBeNull();
  });

  it("takes work between two days, this month unless the page shows days of its own", async () => {
    exportBilling.mockResolvedValue({ ok: false, message: "The first day is after the last." });
    render(<ExportButton of={{ list: "expenses", today: "2026-12-29", everyone: false }} />);
    await click(button("Export"));
    expect(text()).toContain("Your expenses between two days.");
    expect([field("From")!.value, field("To")!.value]).toEqual(["2026-12-01", "2026-12-29"]);
    await type(field("From"), "2026-12-05");
    await click(button("Export", dialog()!));
    expect(exportBilling).toHaveBeenCalledWith({ list: "expenses", format: "csv", from: "2026-12-05", to: "2026-12-29", everyone: false });
    // What went wrong is said in the dialog, and nothing is saved.
    expect(document.querySelector("[role=alert]")!.textContent).toBe("The first day is after the last.");
    expect(saveFile).not.toHaveBeenCalled();
  });
});

describe("Export LEDES file", () => {
  const line = (more: Partial<LedesSetup["lines"][number]> = {}) => ({ kind: "time" as const, taskCode: "L120", timekeeperId: "da000000-0000-4000-8000-0000000000d1", timekeeperName: "Dana Okafor", ...more });
  const setup: LedesSetup = { taxId: "12-3456789", clientCode: "BELL-01", matterCode: null, matterNumber: "2026-0001", lines: [line(), line({ taskCode: null }), line({ taskCode: null })] };
  const show = (more: Partial<LedesSetup> = {}, administers = false) =>
    render(<LedesDialog open onOpenChange={() => {}} invoiceId="i1" number="HO-2026-0412" setup={{ ...setup, ...more }} administers={administers} />);

  it("says what a client's system may refuse, and how the timekeepers are named", async () => {
    show();
    expect(text()).toContain("2 of the 3 time lines have no task code.");
    expect(text()).toContain("Dana Okafor0000000000D1");
    // The firm's tax ID is the owner's and admins' to see and change.
    expect(field("Firm's tax ID")).toBeNull();
    show({ lines: [line({ taskCode: null })] });
    expect(text()).toContain("The time line has no task code.");
    show({ lines: [line()] });
    expect(text()).not.toContain("may refuse");
  });

  it("sends what was typed, and saves the file", async () => {
    exportLedes.mockResolvedValue({ ok: true, name: "HO-2026-0412.txt", content: "LEDES1998B[]" });
    show({ taxId: null }, true);
    await type(field("Firm's tax ID"), "987654321");
    await type(field("Client's matter number"), "7731");
    await click(button("Export"));
    expect(exportLedes).toHaveBeenCalledWith({ invoiceId: "i1", taxId: "987654321", clientCode: "BELL-01", matterCode: "7731", was: { taxId: null, clientCode: "BELL-01", matterCode: null } });
    expect(saveFile).toHaveBeenCalledWith("HO-2026-0412.txt", "LEDES1998B[]", "text/plain;charset=us-ascii");
  });

  it("puts a refusal beside the field it is about", async () => {
    exportLedes.mockResolvedValue({ ok: false, field: "clientCode", message: "Enter the code this client's billing system expects." });
    show({ clientCode: null });
    await click(button("Export"));
    const input = field("Client ID")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)!.textContent).toBe("Enter the code this client's billing system expects.");
    // And takes it back as soon as the field is typed in.
    await type(input, "B");
    expect(input.getAttribute("aria-invalid")).not.toBe("true");
    expect(text()).not.toContain("Enter the code this client's billing system expects.");
  });

  it("shows what someone changed since the page was opened, and keeps what was typed beside it", async () => {
    const now = { taxId: "12-3456789", clientCode: "BELL-02", matterCode: null };
    exportLedes.mockResolvedValueOnce({ ok: false, message: "Someone changed these since you opened the page.", now });
    show();
    await type(field("Client's matter number"), "7731");
    await click(button("Export"));
    expect(document.querySelector("[role=alert]")!.textContent).toBe("Someone changed these since you opened the page.");
    expect([field("Client ID")!.value, field("Client's matter number")!.value]).toEqual(["BELL-02", "7731"]);
    exportLedes.mockResolvedValue({ ok: true, name: "HO-2026-0412.txt", content: "LEDES1998B[]", now: { ...now, matterCode: "7731" } });
    await click(button("Export"));
    // Someone who isn't shown the tax ID doesn't send one.
    expect(exportLedes).toHaveBeenLastCalledWith({ invoiceId: "i1", taxId: null, clientCode: "BELL-02", matterCode: "7731", was: now });
  });

  it("asks someone who can't set the tax ID to have an owner do it", () => {
    show({ taxId: null });
    expect(text()).toContain("The firm's tax ID isn't set");
    expect(button("Export")!.disabled).toBe(true);
  });
});
