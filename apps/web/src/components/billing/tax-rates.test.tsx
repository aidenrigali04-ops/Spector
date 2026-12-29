// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { InvoiceDetail } from "@/lib/billing";
import type { TaxRate } from "@/lib/billing-tax";

/* Sales tax on screen: the firm's rates in Settings, and what a credit note offers (M5, Slice 5d). server/billing/tax.test.ts runs the actions. */
const { notify, saveTaxRate, removeTaxRate, issueCreditNote } = vi.hoisted(() => ({ notify: vi.fn(), saveTaxRate: vi.fn(), removeTaxRate: vi.fn(), issueCreditNote: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/(paper)/(app)/settings/invoicing/list-actions", () => ({ saveTaxRate, removeTaxRate }));
vi.mock("@/app/(paper)/(app)/invoices/correction-actions", () => ({ issueCreditNote, sendCreditNote: vi.fn() }));
const { TaxRates } = await import("./tax-rates");
const { IssueCreditNote } = await import("./credit-note-sheet");

const rates: TaxRate[] = [
  { id: "r1", name: "Hawaii GET", place: "Oahu", ppm: 47_120, isDefault: true },
  { id: "r2", name: "New Mexico tax", place: null, ppm: 76_250, isDefault: false },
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
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const sheet = () => document.querySelector('[role="dialog"]');
const submit = () => act(async () => sheet()!.querySelector("form")!.requestSubmit());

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

describe("the firm's tax rates", () => {
  it("are none until one is added, and say which goes on new invoices", async () => {
    await show(<TaxRates rates={[]} canManage />);
    expect(host.textContent).toContain("Invoices have no tax until the firm adds a rate here.");
    await show(<TaxRates rates={rates} canManage={false} />);
    expect(host.textContent).toContain("4.712%");
    expect(host.textContent).toContain("Oahu");
    expect(host.querySelectorAll("button")).toHaveLength(0);
    expect(host.textContent).toContain("Only owners and admins can change it.");
  });

  it("asks for a percentage it can read, and sends millionths", async () => {
    await show(<TaxRates rates={rates} canManage />);
    await press("Add tax rate");
    await type("Name", "Santa Fe tax");
    await type("Rate", "eight");
    await submit();
    expect(saveTaxRate).not.toHaveBeenCalled();
    expect(field("Rate").getAttribute("aria-invalid")).toBe("true");
    saveTaxRate.mockResolvedValueOnce({ ok: true });
    await type("Rate", "8.1875%");
    await submit();
    expect(saveTaxRate).toHaveBeenCalledWith({ id: null, name: "Santa Fe tax", place: "", ppm: 81_875, isDefault: false });
    expect(sheet()).toBeNull();
  });

  it("removes one with Undo, which brings it back as it was", async () => {
    await show(<TaxRates rates={rates} canManage />);
    removeTaxRate.mockResolvedValueOnce({ ok: true });
    await press("Remove Hawaii GET");
    const [said, how] = notify.mock.calls[0]!;
    expect(said).toBe("Removed Hawaii GET. Drafts and invoices that have it keep it.");
    saveTaxRate.mockResolvedValueOnce({ ok: true });
    expect(await how.undo.run()).toBe(true);
    expect(saveTaxRate).toHaveBeenCalledWith({ id: null, name: "Hawaii GET", place: "Oahu", ppm: 47_120, isDefault: true });
  });
});

describe("a credit note on a taxed invoice", () => {
  const line = (id: string, description: string, amountCents: number, taxed: boolean) => ({ id, kind: "flat_fee", description, amountCents, rateCents: amountCents, quantity: 1, minutes: null, entryDate: null, timekeeperId: null, timekeeperName: null, taxed });
  const invoice = {
    id: "i1", number: "ML-1", clientName: "Bellhaven", recipients: [], lines: [line("a", "Advice", 100_000, true), line("b", "Filing", 40_000, false)],
    tax: { rateId: "r2", name: "New Mexico tax", ppm: 76_250 }, taxCents: 7_625, totalCents: 147_625, amountDueCents: 147_625, clientCreditCents: 0, keepsCredit: true, creditMatterOnly: false,
  } as unknown as InvoiceDetail;

  it("offers each line with its tax, and none on a line that has none", async () => {
    await show(<IssueCreditNote open onOpenChange={() => {}} invoice={invoice} notes={[]} refundable={[]} processingCents={0} emailOn={false} />);
    expect(sheet()!.textContent).toContain("Amounts include New Mexico tax (7.625%).");
    const items = [...sheet()!.querySelectorAll("li")].map((l) => l.textContent);
    expect(items[0]).toContain("$1,076.25");
    expect(items[1]).toContain("$400.00");
    expect(sheet()!.textContent).not.toContain("left of");
  });
});
