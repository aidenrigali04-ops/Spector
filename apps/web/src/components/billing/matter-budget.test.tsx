// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MatterBudget } from "@/server/billing/budget";

/*
 * A matter's fee budget (M5, Slice 5c): the bar on the matter, the dialog that sets it, and the line on its drafts. The
 * action is stood in for; server/billing/budget.test.ts runs the real one.
 */
const { refresh, notify, setMatterBudget } = vi.hoisted(() => ({ refresh: vi.fn(), notify: vi.fn(), setMatterBudget: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/app/(paper)/(app)/invoices/budget-actions", () => ({ setMatterBudget }));
const { BudgetFigure, BudgetNotice } = await import("./matter-budget");

let root: Root;
let host: HTMLElement;
const has = (over: Partial<MatterBudget> = {}): MatterBudget => ({ budgetCents: 10_000_00, usedCents: 8_300_00, canSet: true, ...over });
const show = (el: React.ReactNode) => act(async () => root.render(<TooltipProvider>{el}</TooltipProvider>));
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  setMatterBudget.mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("on the matter", () => {
  it("shows what is used and what is left, or how far over it is", async () => {
    await show(<BudgetFigure matterId="m1" budget={has()} />);
    const meter = () => host.querySelector('[role="meter"]')!;
    expect(host.textContent).toContain("Fee budget$10,000.00");
    expect(host.textContent).toContain("$8,300.00 used, 83%. $1,700.00 left.");
    expect(meter().getAttribute("aria-valuetext")).toBe("83% used, $1,700.00 left");
    await show(<BudgetFigure matterId="m1" budget={has({ usedCents: 11_250_00 })} />);
    expect(host.textContent).toContain("$11,250.00 used, 112%. $1,250.00 over.");
    expect(meter().getAttribute("aria-valuenow")).toBe("100");
    await show(<BudgetFigure matterId="m1" budget={has({ usedCents: 10_000_00 })} />);
    expect(host.textContent).toContain("100%. None left.");
  });

  it("offers to set one, and only to someone who can", async () => {
    await show(<BudgetFigure matterId="m1" budget={has({ budgetCents: null })} />);
    expect(host.textContent).toBe("Set a fee budget");
    await show(<BudgetFigure matterId="m1" budget={has({ budgetCents: null, canSet: false })} />);
    expect(host.textContent).toBe("");
    await show(<BudgetFigure matterId="m1" budget={has({ canSet: false })} />);
    expect(host.textContent).toContain("83%");
    expect(host.querySelector("button")).toBeNull();
  });
});

describe("setting it", () => {
  it("saves what was typed over the budget the page shows, and reads the record again", async () => {
    await show(<BudgetFigure matterId="m1" budget={has()} />);
    await click("Change");
    expect(field().value).toBe("10,000.00");
    await type("twelve");
    await click("Save");
    expect(document.body.textContent).toContain("Enter an amount, like 20,000.");
    expect(setMatterBudget).not.toHaveBeenCalled();
    await type("$12,500");
    await click("Save");
    expect(setMatterBudget).toHaveBeenCalledWith({ matterId: "m1", cents: 12_500_00, was: 10_000_00 });
    expect(notify).toHaveBeenCalledWith("Fee budget set to $12,500.00");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("removes it", async () => {
    await show(<BudgetFigure matterId="m1" budget={has()} />);
    await click("Change");
    await click("Remove budget");
    expect(setMatterBudget).toHaveBeenCalledWith({ matterId: "m1", cents: null, was: 10_000_00 });
    expect(notify).toHaveBeenCalledWith("Fee budget removed");
  });

  it("says someone else changed it, keeps what was typed, and saves over the newer one only when asked again", async () => {
    setMatterBudget.mockResolvedValueOnce({ ok: false, message: "Someone set this budget to $9,000.00 while this was open. Save again to change it.", now: 9_000_00 });
    await show(<BudgetFigure matterId="m1" budget={has()} />);
    await click("Change");
    await type("12,500");
    await click("Save");
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("Someone set this budget to $9,000.00");
    expect(field().value).toBe("12,500");
    expect(refresh).not.toHaveBeenCalled();
    await click("Save");
    expect(setMatterBudget).toHaveBeenLastCalledWith({ matterId: "m1", cents: 12_500_00, was: 9_000_00 });
  });
});

describe("on a draft", () => {
  it("says nothing under 80%, and how it stands from there", async () => {
    for (const budget of [null, has({ budgetCents: null }), has({ usedCents: 7_999_99 })]) {
      await show(<BudgetNotice budget={budget} />);
      expect(host.textContent).toBe("");
    }
    await show(<BudgetNotice budget={has()} />);
    expect(host.textContent).toContain("This matter has used 83% of its fee budget");
    expect(host.textContent).toContain("$8,300.00 of $10,000.00, with this draft and work not billed yet. $1,700.00 left.");
    await show(<BudgetNotice budget={has({ usedCents: 10_000_00 })} />);
    expect(host.textContent).toContain("This matter's fee budget is all used");
    await show(<BudgetNotice budget={has({ usedCents: 10_000_01 })} />);
    expect(host.textContent).toContain("This matter is over its fee budget");
    expect(host.textContent).toContain("$0.01 over.");
  });
});
