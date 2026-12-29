// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { readRecipients, retainerLeftCents, retainerState, type RetainerDetail, type RetainerPayView, type RetainerRow, type RetainerSetup } from "@/lib/billing-retainers";

/*
 * Retainer requests on screen (M5, Slice 5c): asking for one, the list, one request and the page its client pays from.
 * The actions are stood in for; server/billing/retainers.test.ts runs the real ones.
 */
const { refresh, notify, actions, payPageOpened } = vi.hoisted(() => ({
  refresh: vi.fn(),
  notify: vi.fn(),
  payPageOpened: vi.fn(async () => {}),
  actions: { retainerSetup: vi.fn(), requestRetainer: vi.fn(), sendRetainer: vi.fn(), cancelRetainer: vi.fn(), recordRetainerPayment: vi.fn(), retainerPayLink: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/app/(paper)/(app)/invoices/retainers/actions", () => actions);
vi.mock("@/app/(paper)/(app)/invoices/payments/actions", () => ({}));
vi.mock("@/app/(paper)/(pay)/pay/[token]/actions", () => ({ payPageOpened, payByCard: vi.fn(), payByBankTransfer: vi.fn(), authenticateCard: vi.fn() }));
const { RequestRetainer } = await import("./request-retainer");
const { RetainersIndex } = await import("./retainers-index");
const { RetainerPage } = await import("./retainer-page");
const { RetainerPayPage } = await import("./pay/retainer-pay-page");

let root: Root;
let host: HTMLElement;
const show = (el: React.ReactNode) => act(async () => root.render(<TooltipProvider>{el}</TooltipProvider>));
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!;
  return document.getElementById(found.htmlFor) as HTMLInputElement;
};
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

const setup = (over: Partial<RetainerSetup> = {}): RetainerSetup => ({
  matterId: "m1",
  matterName: "Contract dispute",
  firmName: "Marrow & Lisle LLP",
  letterhead: null,
  contacts: [{ name: "Marcus Hale", email: "marcus.hale@example.com" }],
  today: "2026-12-29",
  emailOn: true,
  ...over,
});
const row = (over: Partial<RetainerRow> = {}): RetainerRow => ({
  id: "r1",
  status: "open",
  state: "waiting",
  amountCents: 750_000,
  receivedCents: 0,
  processingCents: 0,
  askedOn: "2026-12-26",
  dueOn: "2027-01-09",
  clientId: "c1",
  clientName: "Bellhaven Marine Supply Inc.",
  matterId: "m1",
  matterName: "Contract dispute",
  ...over,
});

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  actions.retainerSetup.mockResolvedValue({ ok: true, setup: setup() });
  actions.requestRetainer.mockResolvedValue({ ok: true, id: "r9", path: "/pay/tok", sent: true });
  actions.cancelRetainer.mockResolvedValue({ ok: true });
  actions.recordRetainerPayment.mockResolvedValue({ ok: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("where a request stands", () => {
  it("is late only while something is left to pay, and nothing is left on a canceled one", () => {
    const at = (over: Partial<RetainerRow>) => retainerState(row(over), "2026-12-29");
    expect(at({})).toBe("waiting");
    expect(at({ dueOn: "2026-12-29" })).toBe("waiting");
    expect(at({ dueOn: "2026-12-28" })).toBe("late");
    expect(at({ receivedCents: 1 })).toBe("part_paid");
    expect(at({ dueOn: "2026-12-28", processingCents: 750_000 })).toBe("processing");
    expect(at({ status: "canceled", dueOn: "2026-12-28" })).toBe("canceled");
    expect(retainerLeftCents(row({ receivedCents: 250_000, processingCents: 100_000 }))).toBe(400_000);
    expect(retainerLeftCents(row({ status: "canceled" }))).toBe(0);
  });

  it("reads addresses once each, with the names it knows, and says which one is wrong", () => {
    const known = setup().contacts;
    expect(readRecipients("Marcus.Hale@example.com, ap@bellhaven.example; marcus.hale@example.com", known)).toEqual({ to: [known[0], { name: "", email: "ap@bellhaven.example" }], bad: null });
    expect(readRecipients("marcus.hale@", known).bad).toBe("marcus.hale@");
    expect(readRecipients(" ", known)).toEqual({ to: [], bad: null });
  });
});

describe("asking", () => {
  it("starts from the matter's contacts and two weeks, shows the email, and sends it", async () => {
    await show(<RequestRetainer matterId="m1" />);
    await click("Request retainer");
    expect(field("Send to").value).toBe("marcus.hale@example.com");
    expect(field("Pay by").value).toBe("2027-01-12");
    await click("Send request");
    expect(text()).toContain("Enter an amount, like 5,000.");
    expect(actions.requestRetainer).not.toHaveBeenCalled();
    await type(field("Amount"), "5,000");
    await type(field("Note to the client"), "For the hearing.");
    const email = document.querySelector('[data-testid="email-preview"]')!.textContent!;
    expect(email).toContain("Retainer request from Marrow & Lisle LLP: $5,000.00 for Contract dispute");
    expect(email).toContain("For the hearing.");
    await click("Send request");
    expect(actions.requestRetainer).toHaveBeenCalledWith({ matterId: "m1", key: expect.any(String), amountCents: 500_000, dueOn: "2027-01-12", note: "For the hearing.", to: setup().contacts });
    expect(notify).toHaveBeenCalledWith("Asked for $5,000.00. Sent to marcus.hale@example.com.", undefined);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps an address typed before the matter's contacts are in", async () => {
    let arrive: (v: unknown) => void = () => {};
    actions.retainerSetup.mockReturnValue(new Promise((done) => (arrive = done)));
    await show(<RequestRetainer matterId="m1" />);
    await click("Request retainer");
    await type(field("Send to"), "ap@bellhaven.example");
    await act(async () => arrive({ ok: true, setup: setup() }));
    expect(field("Send to").value).toBe("ap@bellhaven.example");
    expect(field("Pay by").value).toBe("2027-01-12");
  });

  it("with email off, makes the request and gives the link to copy", async () => {
    actions.retainerSetup.mockResolvedValue({ ok: true, setup: setup({ emailOn: false }) });
    actions.requestRetainer.mockResolvedValue({ ok: true, id: "r9", path: "/pay/tok", sent: null });
    await show(<RequestRetainer matterId="m1" />);
    await click("Request retainer");
    expect(text()).toContain("Email isn't set up yet");
    await type(field("Amount"), "900");
    await click("Create request");
    expect(actions.requestRetainer.mock.calls[0]![0]).toMatchObject({ amountCents: 90_000, to: [] });
    expect(field("Payment link").value).toBe(`${window.location.origin}/pay/tok`);
    await click("Close");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("keeps what was typed when it is refused", async () => {
    actions.requestRetainer.mockResolvedValue({ ok: false, message: "Choose a day from today to a year from now." });
    await show(<RequestRetainer matterId="m1" />);
    await click("Request retainer");
    await type(field("Amount"), "5000");
    await click("Send request");
    expect(text()).toContain("Choose a day from today to a year from now.");
    expect(field("Amount").value).toBe("5000");
  });
});

describe("the list", () => {
  it("filters, searches by client, matter or amount, and never says a balance", async () => {
    const rows = [row(), row({ id: "r2", status: "paid", state: "paid", amountCents: 500_000, receivedCents: 500_000, clientName: "Harbor Lane Bakery", matterName: "Lease renewal" }), row({ id: "r3", state: "late", amountCents: 120_000 })];
    await show(<RetainersIndex rows={rows} matters={[{ id: "m1", label: "Bellhaven · Contract dispute" }]} shownAtMost={500} />);
    const shown = () => [...host.querySelectorAll("tbody tr")].length;
    expect(host.textContent).toContain("$8,700.00 to come from 2 requests, 1 late.");
    expect(host.textContent).toContain("in your trust records, not here");
    expect(shown()).toBe(3);
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await type(search, "bakery");
    expect(shown()).toBe(1);
    await type(search, "7500");
    expect(shown()).toBe(1);
    expect(host.textContent).toContain("1 of 3 requests");
    await type(search, "nothing like it");
    expect(host.textContent).toContain("No requests match");
    await click("Show all");
    expect(shown()).toBe(3);
  });

  it("with none, offers to ask", async () => {
    await show(<RetainersIndex rows={[]} matters={[]} shownAtMost={500} />);
    expect(host.textContent).toContain("No retainer requests yet");
    expect(button("Request retainer")).toBeTruthy();
  });
});

const detail = (over: Partial<RetainerDetail> = {}): RetainerDetail => ({
  ...row(),
  matterNumber: null,
  firmName: "Marrow & Lisle LLP",
  letterhead: null,
  note: null,
  recipients: [],
  payments: [],
  events: [{ type: "asked", actorName: "Dana Marrow", at: "2026-12-26T19:00:00.000Z", details: { amount_cents: 750_000 } }],
  emailWaiting: false,
  timeZone: "America/New_York",
  ...over,
});

describe("one request", () => {
  it("records a payment into trust, up to what is left", async () => {
    await show(<RetainerPage retainer={detail({ receivedCents: 250_000, state: "part_paid" })} today="2026-12-29" payPath="/pay/tok" emailOn />);
    await click("Record payment");
    expect(field("Amount").value).toBe("5,000.00");
    expect(text()).toContain("Into trust");
    expect(text()).not.toContain("Deposit to");
    expect(text()).not.toContain("From trust");
    await type(field("Amount"), "6,000");
    await click("Record $6,000.00");
    expect(text()).toContain("more than the $5,000.00 left to pay");
    await type(field("Amount"), "1,000");
    await click("Record $1,000.00");
    expect(actions.recordRetainerPayment).toHaveBeenCalledWith("r1", expect.any(String), { method: "check", amountCents: 100_000, receivedOn: "2026-12-29", reference: "" });
  });

  it("can't be canceled while a transfer is on its way, and is only read by someone who views the matter", async () => {
    await show(<RetainerPage retainer={detail({ processingCents: 100_000 })} today="2026-12-29" payPath="/pay/tok" emailOn />);
    expect(button("Cancel request")).toBeUndefined();
    expect(button("Send by email")).toBeTruthy();
    await show(<RetainerPage retainer={detail()} today="2026-12-29" payPath="/pay/tok" emailOn readOnly />);
    expect([...host.querySelectorAll("button")]).toEqual([]);
    expect(host.textContent).toContain("Dana Marrow asked for $7,500.00");
  });
});

describe("the page its client pays from", () => {
  const view = (over: Partial<RetainerPayView> = {}): RetainerPayView => ({
    status: "open",
    firmName: "Marrow & Lisle LLP",
    clientName: "Bellhaven Marine Supply Inc.",
    matterName: "Contract dispute",
    matterNumber: null,
    askedOn: "2026-12-26",
    dueOn: "2027-01-09",
    pastDue: false,
    note: null,
    paymentInstructions: null,
    amountCents: 750_000,
    receivedCents: 0,
    leftCents: 750_000,
    timeZone: "America/New_York",
    paidAt: null,
    payments: [],
    ...over,
  });

  it("says whose money it is, and offers no card whose refund or dispute it can't follow", async () => {
    await show(<RetainerPayPage token="tok" view={view()} letterhead={null} online />);
    expect(host.textContent).toContain("holds this money in trust for you. It stays yours until the firm earns it.");
    expect(button("Pay $7,500.00")).toBeTruthy();
    expect(host.textContent).toContain("4242 4242 4242 4242");
    expect(host.textContent).not.toMatch(/5126|0259/);
    expect(payPageOpened).toHaveBeenCalledWith("tok");
  });

  it("where nothing can be paid online, says to ask how to pay into trust", async () => {
    await show(<RetainerPayPage token="tok" view={view()} letterhead={null} online={false} />);
    expect(host.querySelector('[data-testid="pay-offline"]')!.textContent).toContain("Ask Marrow & Lisle LLP how to pay it into their trust account.");
  });

  it("shows the firm's way to pay into trust by check or wire, until nothing is left to pay", async () => {
    const paymentInstructions = "Checks to Marrow & Lisle LLP Client Trust Account.";
    await show(<RetainerPayPage token="tok" view={view({ paymentInstructions })} letterhead={null} online />);
    expect(host.textContent).toContain("Other ways to pay");
    expect(host.textContent).toContain(paymentInstructions);
    await show(<RetainerPayPage token="tok" view={view({ paymentInstructions })} letterhead={null} online={false} />);
    expect(host.querySelector('[data-testid="pay-offline"]')!.textContent).toContain("Pay it into the firm's trust account, as below.");
    expect(host.textContent).not.toContain("Ask Marrow & Lisle LLP");
    await show(<RetainerPayPage token="tok" view={view({ paymentInstructions, status: "paid", receivedCents: 750_000, leftCents: 0 })} letterhead={null} online />);
    expect(host.textContent).not.toContain(paymentInstructions);
  });

  it("shows what is left after a part, a transfer on its way, and the receipt", async () => {
    await show(<RetainerPayPage token="tok" view={view({ receivedCents: 250_000, leftCents: 500_000 })} letterhead={null} online />);
    expect(host.querySelector('[data-testid="pay-amount"]')!.textContent).toBe("$5,000.00");
    const transfer = { method: "bank_transfer" as const, status: "processing" as const, amountCents: 500_000, receivedOn: "2026-12-29", cardLast4: null, settlesOn: "2027-01-04" };
    await show(<RetainerPayPage token="tok" view={view({ receivedCents: 250_000, leftCents: 0, payments: [transfer] })} letterhead={null} online />);
    expect(host.textContent).toContain("A bank transfer of $5,000.00 is processing");
    expect(host.querySelector('[data-testid="pay-amount"]')!.textContent).toBe("$5,000.00");
    await show(<RetainerPayPage token="tok" view={view({ status: "paid", receivedCents: 750_000, leftCents: 0, paidAt: "2026-12-29T15:00:00Z", payments: [{ ...transfer, status: "succeeded", amountCents: 750_000 }] })} letterhead={null} online />);
    expect(host.textContent).toContain("Paid in full");
  });
});
