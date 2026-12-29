// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { FirmExpenseType, FlatFee } from "@/lib/billing-lists";

/* The firm's lists in Settings, Invoicing on screen (M5, Slice 5d). server/billing/lists.test.ts runs the actions. */
const { notify, saveExpenseType, removeExpenseType, saveFlatFee, removeFlatFee } = vi.hoisted(() => ({
  notify: vi.fn(),
  saveExpenseType: vi.fn(),
  removeExpenseType: vi.fn(),
  saveFlatFee: vi.fn(),
  removeFlatFee: vi.fn(),
}));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/app/(paper)/(app)/settings/invoicing/list-actions", () => ({ saveExpenseType, removeExpenseType, saveFlatFee, removeFlatFee }));
const { ExpenseTypes, FlatFees } = await import("./billing-lists");

const types: FirmExpenseType[] = [
  { key: "courier", name: "Courier", ledesCode: "E107", removed: false },
  { key: "other", name: "Other", ledesCode: "E124", removed: false },
];
const fees: FlatFee[] = [
  { id: "f1", name: "Demand letter", description: "Preparing and sending a demand letter", priceCents: 75_000 },
  { id: "f2", name: "Will", description: "Will", priceCents: 40_000 },
];

let root: Root;
let host: HTMLElement;
const show = (el: React.ReactNode) => act(async () => root.render(<TooltipProvider>{el}</TooltipProvider>));
const button = (name: string) => [...document.querySelectorAll("button")].filter((b) => (b.getAttribute("aria-label") ?? b.textContent) === name).at(-1);
const press = (name: string) => act(async () => button(name)!.click());
const field = (label: string) => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!.htmlFor) as HTMLInputElement;
const type = (label: string, value: string) =>
  act(async () => {
    const el = field(label);
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const sheet = () => document.querySelector('[role="dialog"]');

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe("expense types", () => {
  it("shows each with its code, and Other can't be removed", async () => {
    await show(<ExpenseTypes types={types} canManage />);
    expect(host.textContent).toContain("E107 Delivery and messengers");
    expect(button("Remove Courier")).toBeTruthy();
    expect(button("Edit Other")).toBeTruthy();
    expect(button("Remove Other")).toBeUndefined();
  });

  it("is only to read for those who don't change it", async () => {
    await show(<ExpenseTypes types={types} canManage={false} />);
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).toContain("Only owners and admins can change it.");
  });

  it("adds one, and says under the name what is wrong with it", async () => {
    await show(<ExpenseTypes types={types} canManage />);
    await press("Add type");
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(sheet()!.textContent).toContain("Give the type a name.");
    expect(document.activeElement).toBe(field("Name"));
    saveExpenseType.mockResolvedValueOnce({ ok: false, field: "name", message: "The firm has a type with this name." });
    await type("Name", "Courier");
    expect(sheet()!.textContent).not.toContain("Give the type a name.");
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(field("Name").getAttribute("aria-invalid")).toBe("true");
    saveExpenseType.mockResolvedValueOnce({ ok: true });
    await type("Name", "Mediator");
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(saveExpenseType).toHaveBeenLastCalledWith({ key: null, name: "Mediator", ledesCode: "E124" });
    expect(notify).toHaveBeenCalledWith("Added Mediator");
    expect(sheet()).toBeNull();
  });

  it("stays open while it saves, so an answer never closes another sheet", async () => {
    await show(<ExpenseTypes types={types} canManage />);
    await press("Edit Courier");
    let answer!: (r: object) => void;
    saveExpenseType.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(button("Cancel")!.disabled).toBe(true);
    await act(async () => void document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(sheet()).not.toBeNull();
    await act(async () => answer({ ok: true }));
    expect(sheet()).toBeNull();
  });

  it("removes one with Undo, which adds it again", async () => {
    await show(<ExpenseTypes types={types} canManage />);
    removeExpenseType.mockResolvedValueOnce({ ok: true, kept: true });
    await press("Remove Courier");
    expect(removeExpenseType).toHaveBeenCalledWith("courier");
    const [said, how] = notify.mock.calls[0]!;
    expect(said).toBe("Removed Courier. Expenses that have it keep it.");
    saveExpenseType.mockResolvedValueOnce({ ok: true });
    expect(await how.undo.run()).toBe(true);
    expect(saveExpenseType).toHaveBeenCalledWith({ key: null, name: "Courier", ledesCode: "E107" });
    removeExpenseType.mockRejectedValueOnce(new Error("offline"));
    await press("Remove Courier");
    expect(notify).toHaveBeenLastCalledWith("Couldn't reach Spector. Try again.", { tone: "danger" });
  });
});

describe("flat fees", () => {
  it("offers to add the first one", async () => {
    await show(<FlatFees fees={[]} canManage />);
    expect(host.textContent).toContain("No flat fees yet");
    expect([...host.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Add flat fee"]);
  });

  it("asks for a price, and sends whole cents", async () => {
    await show(<FlatFees fees={fees} canManage />);
    expect(host.textContent).toContain("$750.00");
    await press("Add flat fee");
    await type("Name", "Trademark filing");
    await type("Price", "about 900");
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(sheet()!.textContent).toContain("Enter the price like 1500 or 1,500.00.");
    expect(document.activeElement).toBe(field("Price"));
    expect(saveFlatFee).not.toHaveBeenCalled();
    saveFlatFee.mockResolvedValueOnce({ ok: true });
    await type("Price", "1,250.5");
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(saveFlatFee).toHaveBeenCalledWith({ id: null, name: "Trademark filing", description: "", priceCents: 125_050 });
  });

  it("words that only repeat the name follow it when it changes", async () => {
    await show(<FlatFees fees={fees} canManage />);
    await press("Edit Will");
    expect(field("What the invoice says").value).toBe("");
    expect(field("Price").value).toBe("400.00");
    await type("Name", "Simple will");
    saveFlatFee.mockResolvedValueOnce({ ok: false, message: "This flat fee was removed. Reload to see the list as it is." });
    await act(async () => sheet()!.querySelector("form")!.requestSubmit());
    expect(saveFlatFee).toHaveBeenCalledWith({ id: "f2", name: "Simple will", description: "", priceCents: 40_000 });
    expect(sheet()!.querySelector('[role="alert"]')!.textContent).toContain("This flat fee was removed.");
  });
});
