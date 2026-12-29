// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingRun, RunCandidate, RunInvoice } from "@/server/billing/runs";

/** Billing runs on the page (M5, Slice 5a): what starts ticked, what is billed, and one failure not stopping the rest. */

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/invoices/runs" }));
const createBillingRun = vi.fn();
vi.mock("@/app/(paper)/(app)/invoices/run-actions", () => ({ createBillingRun: (...a: unknown[]) => createBillingRun(...a) }));
const actions = { approveInvoice: vi.fn(), finalizeInvoice: vi.fn(), requestInvoiceApproval: vi.fn(), sendInvoice: vi.fn(), createInvoiceDraft: vi.fn() };
vi.mock("@/app/(paper)/(app)/invoices/actions", () => ({
  approveInvoice: (...a: unknown[]) => actions.approveInvoice(...a),
  finalizeInvoice: (...a: unknown[]) => actions.finalizeInvoice(...a),
  requestInvoiceApproval: (...a: unknown[]) => actions.requestInvoiceApproval(...a),
  sendInvoice: (...a: unknown[]) => actions.sendInvoice(...a),
  createInvoiceDraft: vi.fn(),
}));

const { BillClients } = await import("./bill-clients");
const { BillingRunPage } = await import("./billing-run");

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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
const box = (name: string) => document.querySelector<HTMLElement>(`[role=checkbox][aria-label="${name}"]`);
const isOn = (name: string) => box(name)?.getAttribute("aria-checked");
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.textContent === name);
const click = (el: Element | null | undefined) =>
  act(async () => {
    if (!el) throw new Error("nothing to click");
    (el as HTMLElement).click();
  });
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

const candidate = (id: string, more: Partial<RunCandidate> = {}): RunCandidate => ({
  matterId: id,
  matterLabel: `Matter ${id}`,
  clientId: `client-${id}`,
  clientName: `Client ${id}`,
  leadId: null,
  leadName: null,
  practiceArea: null,
  feeTerms: "hourly",
  billsTime: true,
  closed: false,
  items: 1,
  minutes: 60,
  timeCents: 40000,
  expenseCents: 0,
  oldest: "2026-11-03",
  draftId: null,
  ...more,
});
const bill = (candidates: RunCandidate[]) => render(<BillClients through="2026-11-30" today="2026-12-28" candidates={candidates} runs={[]} timeZone="America/New_York" />);

describe("Bill clients", () => {
  it("starts with a matter that has a draft, or nothing to charge, unticked", () => {
    bill([candidate("A"), candidate("B", { draftId: "d1" }), candidate("C", { timeCents: 0 }), candidate("D", { feeTerms: "flat_fee", billsTime: false, minutes: 0, timeCents: 0, expenseCents: 2500 })]);
    expect(["A", "B", "C", "D"].map((m) => isOn(`Bill Matter ${m}`))).toEqual(["true", "false", "false", "true"]);
    expect(document.querySelector('a[href="/invoices/d1"]')!.textContent).toBe("Has a draft already");
    expect(text()).toContain("Flat fee: expenses only");
    expect(text()).toContain("2 matters ticked · $425.00");
  });

  it("bills only what is ticked and shown, with the same key on a retry", async () => {
    createBillingRun.mockResolvedValueOnce({ ok: false, message: "Something went wrong. Try again." }).mockResolvedValueOnce({ ok: true, id: "run-1" });
    bill([candidate("A"), candidate("B"), candidate("C", { timeCents: 10000 })]);
    await type(document.querySelector<HTMLInputElement>('[aria-label="Smallest amount"]')!, "200");
    expect(box("Bill Matter C")).toBeNull();
    await click(box("Bill Matter B"));
    await click(button("Create 1 draft"));
    expect(text()).toContain("Something went wrong. Try again.");
    await click(button("Create 1 draft"));
    expect(push).toHaveBeenCalledWith("/invoices/runs/run-1");
    const [first, second] = createBillingRun.mock.calls.map((c) => c[0] as { key: string });
    expect(first).toMatchObject({ through: "2026-11-30", matters: ["A"] });
    expect(second!.key).toBe(first!.key);
  });

  it("asks for another run when the choice changed after a dropped connection", async () => {
    createBillingRun.mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce({ ok: true, id: "run-2" });
    bill([candidate("A"), candidate("B")]);
    await click(button("Create 2 drafts"));
    expect(text()).toContain("never made twice");
    await click(box("Bill Matter A"));
    await click(button("Create 1 draft"));
    const [first, second] = createBillingRun.mock.calls.map((c) => c[0] as { key: string; matters: string[] });
    expect([first!.matters, second!.matters]).toEqual([["A", "B"], ["B"]]);
    expect(second!.key).not.toBe(first!.key);
  });
});

const invoice = (id: string, more: Partial<RunInvoice> = {}): RunInvoice => ({
  id,
  version: 3,
  number: null,
  clientId: `client-${id}`,
  clientName: `Client ${id}`,
  matterId: `matter-${id}`,
  matterLabel: `Matter ${id}`,
  status: "draft",
  displayStatus: "draft",
  daysPastDue: 0,
  totalCents: 10000,
  approval: "waiting",
  asked: false,
  returnNote: null,
  canApprove: true,
  canFinalize: true,
  hasRecipient: true,
  sent: false,
  queued: false,
  canSend: false,
  left: 0,
  ...more,
});
const show = (invoices: RunInvoice[], emailOn = true) => {
  const run: BillingRun = { id: "run-1", throughDate: "2026-11-30", createdAt: "2026-12-01T15:00:00.000Z", createdByName: "Dana Okafor", invoices };
  return render(<BillingRunPage run={run} emailOn={emailOn} timeZone="America/New_York" />);
};

describe("a billing run", () => {
  it("offers each person what they can do", () => {
    show([invoice("A", { canApprove: false, canFinalize: false }), invoice("B", { approval: "approved", canApprove: false, asked: true }), invoice("C", { canApprove: false, canFinalize: false, asked: true })]);
    expect(button("Ask for approval")!.disabled).toBe(true);
    expect(button("Approve")).toBeUndefined();
    // C waits for its attorney, so there is nothing to tick.
    expect(box("Tick the draft for Matter C")).toBeNull();
    expect([...document.querySelectorAll("th[scope=rowgroup]")].map((h) => h.textContent)).toEqual(["To review 1", "Waiting for approval 1", "Approved 1"]);
  });

  it("finalizes and sends the ticked ones, leaves out those that can't go, and names what failed", async () => {
    actions.finalizeInvoice.mockImplementation(async (id: string) => (id === "B" ? { ok: false, message: "This draft changed in another tab. Reload to see it." } : { ok: true, number: "ML-2026-0001" }));
    actions.sendInvoice.mockResolvedValue({ ok: true, sent: true });
    show([invoice("A"), invoice("B"), invoice("C", { hasRecipient: false }), invoice("D", { status: "open", displayStatus: "open", number: "ML-2026-0009", canSend: true, canFinalize: false, canApprove: false }), invoice("E", { totalCents: 0 })]);
    await click(box("Tick every invoice that needs something"));
    await click(button("Finalize and send (5)"));
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Finalize and send 3 invoices?");
    expect(dialog.textContent).toContain("$300.00 in all");
    expect(dialog.textContent).toContain("Client C · Matter C: nobody is named under Bill to.");
    expect(dialog.textContent).toContain("Client E · Matter E: it comes to $0.00.");
    await click(button("Finalize and send", dialog));
    await act(async () => {
      await vi.waitFor(() => expect(text()).toContain("Finalized and sent 2 invoices."));
    });
    expect(text()).toContain("changed in another tab");
    expect(actions.finalizeInvoice.mock.calls.map((c) => [c[0], c[2]])).toEqual([["A", 3], ["B", 3]]);
    expect(actions.sendInvoice.mock.calls.map((c) => c[0])).toEqual(["A", "D"]);
    // What failed stays ticked, to try again.
    expect([isOn("Tick the draft for Matter B"), isOn("Tick the draft for Matter A")]).toEqual(["true", "false"]);
  });

  it("says when the mail server hasn't taken an email, and never that it was sent", async () => {
    actions.finalizeInvoice.mockResolvedValue({ ok: true, number: "ML-2026-0001" });
    actions.sendInvoice.mockResolvedValue({ ok: true, sent: false });
    show([invoice("A")]);
    await click(box("Tick the draft for Matter A"));
    await click(button("Finalize and send (1)"));
    await click(button("Finalize and send", document.querySelector("[role=dialog]")!));
    await act(async () => {
      await vi.waitFor(() => expect(text()).toContain("1 invoice waiting to be emailed"));
    });
    expect(text()).toContain("The mail server didn't take 1 email yet.");
    expect(text()).not.toContain("Finalized and sent 1 invoice.");
  });

  it("stops after the invoice in hand when someone leaves the page", async () => {
    let finish: (r: { ok: true }) => void = () => {};
    actions.approveInvoice.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    show([invoice("A"), invoice("B")]);
    await click(box("Tick every invoice that needs something"));
    await click(button("Approve (2)"));
    expect(text()).toContain("Approving 1 of 2");
    render(null);
    await act(async () => finish({ ok: true }));
    expect(actions.approveInvoice).toHaveBeenCalledTimes(1);
  });
});
