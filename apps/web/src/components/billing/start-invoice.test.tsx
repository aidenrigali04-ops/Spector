// @vitest-environment jsdom
import type { InvoiceInWords, ReadInvoiceWords, WorkToBill } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Starting an invoice in words (M5, Slice 6e): what's shown before anything is made, which matter when it isn't clear, and
 * what Create draft makes. The route and the actions are stood in for; server/billing/invoice-words-route.test.ts runs
 * the real ones.
 */

const start = vi.hoisted(() => ({ createInvoiceDraft: vi.fn<(matter: string) => Promise<{ ok: true; id: string }>>(async () => ({ ok: true, id: "empty-1" })) }));
const words = vi.hoisted(() => ({ createInvoiceFromWords: vi.fn<(matter: string, input: unknown) => Promise<{ ok: true; id: string } | { ok: false; message: string }>>(async () => ({ ok: true, id: "new-1" })) }));
vi.mock("@/app/(paper)/(app)/invoices/actions", () => start);
vi.mock("@/app/(paper)/(app)/invoices/in-words-actions", () => words);
const { StartInvoice } = await import("./start-invoice");

const DISPUTE = { id: "8a41ad73-5e6f-4081-9293-a4b5c6d7e8f9", label: "Bellhaven · Contract dispute" };
const LEASE = { id: "9b52be84-6f70-4192-a3a4-b5c6d7e8f90a", label: "Bellhaven · Lease renewal" };
const SAM = { id: "7f309c62-4d5e-4f70-8182-93a4b5c6d7e8", name: "Sam Reyes" };
const entry = (id: string, over: Partial<WorkToBill> = {}): WorkToBill => ({ id, kind: "time", day: "2026-12-10", who: SAM, words: "Drafted the opposition", minutes: 90, cents: 60_000, noCharge: false, ...over });
const INVOICE: InvoiceInWords = {
  work: [entry("draft"), entry("call", { words: "Call with the client", minutes: 30, cents: 20_000 })],
  free: ["call"],
  stays: 1,
  days: { from: null, to: "2026-12-15" },
  choices: [{ what: "leave_out", words: "the travel", work: [{ id: "travel", day: "2026-12-04", who: "Sam Reyes", words: "Travel to the deposition" }] }],
  fees: [{ id: null, kind: "expense", words: "Filing fee", cents: 40_000, from: "$400 for the filing fee" }],
  terms: "net_15",
  discount: { kind: "percent", basisPoints: 1000 },
  discountFrom: "10% off the whole bill",
  memo: null,
  notes: ["Not used: “cc their accountant”."],
};
const READ: ReadInvoiceWords = { status: "read", matter: DISPUTE, invoice: INVOICE, draftId: "draft-9", billsTime: true };

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (read: ReadInvoiceWords | { error: string }, status = 200) => fetched.mockImplementation(async () => Response.json(read, { status }));
const sent = () => fetched.mock.calls.map(([url, init]) => [url, JSON.parse(String(init.body))]);
const onStarted = vi.fn();
let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  answers(READ);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function mount({ matterId = null, wordsFor = SAM.id }: { matterId?: string | null; wordsFor?: string | null } = {}) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <StartInvoice matters={[DISPUTE, LEASE]} matterId={matterId} wordsFor={wordsFor} cancel={<button type="button">Cancel</button>} onStarted={onStarted} />
      </TooltipProvider>,
    ),
  );
}
const box = () => document.querySelector("textarea");
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === name);
const press = (name: string) => act(async () => button(name)!.click());
const status = () => document.querySelector('[role="status"]')!.textContent;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box(), text);
    box()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = (over: KeyboardEventInit = {}) => act(async () => void box()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...over })));

describe("starting an invoice", () => {
  it("is only a matter to choose while words are off", async () => {
    mount({ wordsFor: null, matterId: LEASE.id });
    expect(box()).toBeNull();
    expect(button("Fill in with Spector")).toBeUndefined();
    await press("Start draft");
    expect(start.createInvoiceDraft).toHaveBeenCalledWith(LEASE.id);
    expect(onStarted).toHaveBeenCalledWith("empty-1");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("shows what the words come to, and makes nothing until Create draft", async () => {
    mount();
    expect(button("Start draft")!.disabled).toBe(true);
    type("  Bill Bellhaven through the 15th ");
    expect(button("Start draft")).toBeUndefined();
    await enter({ shiftKey: true });
    expect(fetched).not.toHaveBeenCalled();
    await enter();
    expect(sent()).toEqual([["/api/billing/invoices/words", { words: "Bill Bellhaven through the 15th", matterId: null }]]);
    const text = document.querySelector("section")!.textContent!;
    for (const part of ["Bellhaven · Contract dispute", "2 time entries, 2.0 hours, $600.00", "Through Dec 15, 2026", "1 other stays unbilled", "“the travel”", "Dec 4, 2026 · Sam Reyes · Travel to the deposition", "Filing fee, $400.00", "From your words: “$400 for the filing fee”", "10%", "From your words: “10% off the whole bill”", "Net 15", "$1,000.00 before the discount and any tax", "Not used: “cc their accountant”."]) expect(text).toContain(part);
    expect(document.querySelector('a[href="/invoices/draft-9/edit"]')).not.toBeNull();
    expect(status()).toBe("Spector has read it. Check it, then create the draft.");
    expect(document.activeElement).toBe(button("Create draft"));
    expect(words.createInvoiceFromWords).not.toHaveBeenCalled();
    await press("Create draft");
    expect(words.createInvoiceFromWords).toHaveBeenCalledWith(DISPUTE.id, { work: ["draft", "call"], free: ["call"], fees: [{ kind: "expense", words: "Filing fee", cents: 40_000 }], terms: "net_15", discount: { kind: "percent", basisPoints: 1000 }, memo: null });
    expect(onStarted).toHaveBeenCalledWith("new-1");
  });

  it("counts the time and the expenses apart, so one kind too many is seen", async () => {
    const cost = (id: string) => entry(id, { kind: "expense", minutes: null, cents: 4_500 });
    const work = [entry("draft"), cost("copies"), cost("courier")];
    for (const [on, says] of [[work, "1 time entry, 2 expenses, 1.5 hours, $690.00"], [work.slice(1, 2), "1 expense, $45.00"]] as const) {
      answers({ ...READ, invoice: { ...INVOICE, work: [...on], free: [] } });
      mount();
      type("Bill Bellhaven");
      await press("Fill in with Spector");
      expect(document.querySelector("section")!.textContent).toContain(`Work${says}`);
      act(() => root?.unmount());
      root = null;
      document.body.innerHTML = "";
    }
  });

  it("forgets the reading when the words change or it's dismissed", async () => {
    mount();
    type("Bill Bellhaven");
    await press("Fill in with Spector");
    type("Bill Bellhaven for June");
    expect(document.querySelector("section")).toBeNull();
    await press("Fill in with Spector");
    await press("Dismiss");
    expect(document.querySelector("section")).toBeNull();
    expect(box()!.value).toBe("Bill Bellhaven for June");
    expect(words.createInvoiceFromWords).not.toHaveBeenCalled();
  });

  it("asks which matter, and goes on with the one pressed", async () => {
    mount();
    answers({ status: "which", matters: [DISPUTE, LEASE] });
    type("Bill Bellhaven");
    await press("Fill in with Spector");
    expect(status()).toBe("Which matter is it for?");
    expect(button("Fill in with Spector")!.disabled).toBe(true);
    answers({ ...READ, matter: LEASE });
    await press(LEASE.label);
    expect(sent().at(-1)).toEqual(["/api/billing/invoices/words", { words: "Bill Bellhaven", matterId: LEASE.id }]);
    await press("Create draft");
    expect(words.createInvoiceFromWords.mock.calls[0]![0]).toBe(LEASE.id);
  });

  it("says when it can't, and an empty draft can still be started", async () => {
    mount({ matterId: DISPUTE.id });
    answers({ error: "This looks like it's about Bellhaven, a client who declined AI use." }, 403);
    type("Bill Bellhaven");
    await press("Fill in with Spector");
    expect(status()).toBe("This looks like it's about Bellhaven, a client who declined AI use.");
    // Asked again it would be the same.
    expect(button("Fill in with Spector")!.disabled).toBe(true);
    await press("Start empty draft");
    expect(start.createInvoiceDraft).toHaveBeenCalledWith(DISPUTE.id);
  });

  it("keeps the reading and says why when the draft wasn't made", async () => {
    words.createInvoiceFromWords.mockResolvedValueOnce({ ok: false, message: "Some of this work was billed or changed meanwhile. Read it again." });
    mount();
    type("Bill Bellhaven");
    await press("Fill in with Spector");
    await press("Create draft");
    expect(document.querySelector("section")!.textContent).toContain("Some of this work was billed or changed meanwhile. Read it again.");
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("says when it isn't a request for an invoice, or nothing was found", async () => {
    mount();
    answers({ status: "not_an_invoice" });
    type("What does Bellhaven owe?");
    await press("Fill in with Spector");
    expect(status()).toBe("This doesn't ask for an invoice, so Spector left it.");
    answers({ status: "which", matters: [] });
    type("Bill Quillfeather");
    await press("Fill in with Spector");
    expect(status()).toBe("Spector didn't find the matter in this. Choose it under Matter.");
  });
});
