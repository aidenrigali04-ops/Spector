// @vitest-environment jsdom
import { markupToDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AgreementRetainer, SigningRetainer } from "@/lib/agreement-retainers";
import type { AgreementDetail } from "@/server/agreements/queries";
import type { SigningView } from "@/server/agreements/signing";

/*
 * A retainer asked for in the agreement (Agreements, Slice 29), on its three screens: the Send dialog, the agreement's
 * page, and the page the client signs on and pays from.
 */

const send = vi.hoisted(() => vi.fn<(name: string, input: Record<string, unknown>) => Promise<{ ok: true; data: object }>>(async () => ({ ok: true, data: {} })));
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: send, approvalStateFor: vi.fn(), markOutboxHandled: vi.fn(), saveAgreementBody: vi.fn() }));
const askNow = vi.hoisted(() => vi.fn<(id: string) => Promise<{ ok: true } | { ok: false; message: string }>>(async () => ({ ok: true })));
vi.mock("@/app/(paper)/(app)/agreements/retainer-actions", () => ({ askForRetainerNow: askNow }));
vi.mock("@/app/(paper)/(app)/agreements/onboarding-actions", () => ({ takeEngagementOffMatter: vi.fn() }));
vi.mock("@/app/(paper)/(sign)/sign/[token]/actions", () => ({ finishSigning: vi.fn(), declineSigning: vi.fn(), signingPageOpened: vi.fn(async () => {}) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));

const { AgreementView } = await import("./agreement-view");
const { SendDialog } = await import("./send-dialog");
const { SigningPage } = await import("./signing/signing-page");
const { ShellContext } = await import("../shell/shell-context");

const NOW = "2026-12-14T15:00:00Z";
const CONTENT = markupToDoc("# Engagement letter\n\nA retainer of {{Fee.Retainer}}.\n\n[[signature:client]]");
const person = (id: string, name: string, over: object = {}) => ({
  id, name, email: `${id}@example.com`, role: "signer", status: "pending", color: 0, signing_order: 1, role_key: "client", person_id: null, viewed_at: null, completed_at: null, decline_reason: null, in_app: false, turn: false, access_code: false, ...over,
});
const agreement = (over: object = {}) =>
  ({
    id: "a1", title: "Engagement letter", status: "draft", client_id: "c1", client_name: "Bellhaven", matter_id: "m1", matter_number: "2026-0107", matter_title: "Harbor lease", owner_id: "u-dana", owner_name: "Dana Okafor", value_cents: null, currency: "USD",
    template_name: null, sent_at: null, expires_at: null, completed_at: null, voided_at: null, deleted_at: null, signing_order: false, content: CONTENT, variables: { "Fee.Retainer": "$5,000" }, body_version: "v1", remind_every_days: 3, email_subject: null, email_message: null,
    recipients: [person("marcus", "Marcus Hale")], me: null, approval: { status: null, approver_id: null, approver_name: null, requested_at: null, decided_at: null, current: false, approver_can_decide: false }, approvers: [], events: [], values: [], outbox: [],
    missing: [], usedVariables: ["Fee.Retainer"], fields: [{ id: "signature-client-1", kind: "signature", role: "client", required: true, label: null }], exclusions: [], canSend: true, ...over,
  }) as unknown as AgreementDetail;
const asking = (over: Partial<AgreementRetainer> = {}): AgreementRetainer => ({ matterId: "m1", canAsk: true, canAskNow: false, emailOn: true, asks: null, ...over });

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  send.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const draw = (what: React.ReactNode) =>
  act(() =>
    root.render(
      <ShellContext.Provider value={{ notify: vi.fn() } as never}>
        <TooltipProvider>{what}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name)!;
const toggle = () => document.querySelector<HTMLButtonElement>('[role="switch"][aria-label^="Ask for a retainer"]');
const amount = () => document.querySelector<HTMLInputElement>('input[inputmode="decimal"]');
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount()!, value);
    amount()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (el: HTMLElement) => act(async () => el.click());

describe("sending", () => {
  const open = (retainer: AgreementRetainer | null, a = agreement()) => draw(<SendDialog agreement={a} retainer={retainer} onClose={vi.fn()} onSent={vi.fn()} />);

  it("asks for nothing unless it's turned on", async () => {
    open(asking());
    expect(toggle()!.getAttribute("aria-checked")).toBe("false");
    expect(amount()).toBeNull();
    await press(button("Send"));
    expect(send).toHaveBeenCalledWith("send_agreement", expect.objectContaining({ agreement_id: "a1", retainer: null }));
  });

  it("starts from the amount in the text, says when it's another, and sends what's written", async () => {
    open(asking());
    await press(toggle()!);
    expect(amount()!.value).toBe("5,000.00");
    expect(text()).toContain("Marcus Hale gets an email with the link to pay");
    expect(text()).not.toContain("The agreement says");
    type("2,500");
    expect(text()).toContain("The agreement says $5,000.00.");
    await press(button("Send"));
    expect(send).toHaveBeenCalledWith("send_agreement", expect.objectContaining({ retainer: { amount_cents: 250_000, due_in_days: 14 } }));
  });

  it.each(["", "0", "lots", "-5", "100,000,000.00"])("doesn't send with %j for the amount", async (written) => {
    open(asking());
    await press(toggle()!);
    type(written);
    await press(button("Send"));
    expect(send).not.toHaveBeenCalled();
    expect(amount()!.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(amount());
  });

  it("keeps what an earlier sending asked for, and says when no email goes", async () => {
    open(asking({ emailOn: false, asks: { amountCents: 120_000, dueInDays: 21, unasked: null, askedSince: false, request: null } }));
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
    expect(amount()!.value).toBe("1,200.00");
    expect(text()).toContain("Email isn't set up, so nothing is sent.");
    await press(button("Send"));
    expect(send).toHaveBeenCalledWith("send_agreement", expect.objectContaining({ retainer: { amount_cents: 120_000, due_in_days: 21 } }));
  });

  it("isn't offered to someone who can't bill on the matter, or when nobody outside the firm signs as the client", () => {
    open(null);
    expect(toggle()).toBeNull();
    open(asking({ canAsk: false }));
    expect(toggle()).toBeNull();
    open(asking(), agreement({ recipients: [person("gil", "Gil Stone", { role_key: "guarantor" }), person("sam", "Sam Ortiz", { in_app: true })] }));
    expect(toggle()).toBeNull();
  });
});

describe("the agreement's page", () => {
  const show = (status: string, asks: AgreementRetainer["asks"], over: Partial<AgreementRetainer> = {}) => draw(<AgreementView agreement={agreement({ status })} retainer={asking({ asks, ...over })} reader={{ id: "u-dana" }} now={NOW} timeZone="America/New_York" />);
  const section = () => document.querySelector<HTMLElement>('section[aria-label="Retainer"]');
  const asks = { amountCents: 250_000, dueInDays: 7, unasked: null, askedSince: false, request: null };

  it("says what will be asked, then the request, with the way to it", () => {
    show("sent", asks);
    expect(section()!.textContent).toBe("The client is asked for a $2,500.00 retainer once everyone has signed, due within 7 days of everyone signing.");
    show("completed", { ...asks, request: { id: "r1", status: "open", dueOn: "2026-12-26", receivedCents: 100_000 } });
    expect(section()!.textContent).toContain("The client was asked for a $2,500.00 retainer, due Dec 26, 2026. $1,000.00 has come in.");
    expect(section()!.querySelector("a")!.getAttribute("href")).toBe("/invoices/retainers/r1");
  });

  it("says why the client wasn't asked, and asks now", async () => {
    show("completed", { ...asks, unasked: "left" }, { canAskNow: true });
    expect(section()!.textContent).toContain("wasn't asked for the $2,500.00 retainer: whoever set it up has left the firm.");
    askNow.mockResolvedValueOnce({ ok: false, message: "This matter is closed. Reopen it to ask for the retainer." });
    await press(button("Ask for it now"));
    expect(askNow).toHaveBeenCalledWith("a1");
    expect(section()!.querySelector('[role="alert"]')!.textContent).toContain("This matter is closed.");
    await press(button("Ask for it now"));
    expect(section()!.querySelector('[role="alert"]')).toBeNull();
  });

  it("sends someone who can't ask now to the matter, and doesn't ask twice for one asked for since", () => {
    show("completed", { ...asks, unasked: "closed" });
    expect(button("Ask for it now")).toBeUndefined();
    expect(section()!.querySelector("a")!.getAttribute("href")).toBe("/matters/m1");
    show("completed", { ...asks, unasked: "matter" });
    expect(section()!.querySelector("a")).toBeNull();
    show("completed", { ...asks, unasked: "left", askedSince: true }, { canAskNow: true });
    expect(section()!.textContent).toContain("One has been asked for on the matter since.");
    expect(button("Ask for it now")).toBeUndefined();
    expect(section()!.querySelector("a")!.getAttribute("href")).toBe("/matters/m1");
  });

  it("is what shows once it's sent, whichever of the draft's tabs it was sent from", () => {
    // A finished draft opens on Fields, which a sent agreement doesn't have.
    show("draft", null);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain("Fields");
    show("sent", asks);
    expect(document.querySelector('[role="tab"][aria-selected="true"]')!.textContent).toContain("Recipients");
    expect(section()).not.toBeNull();
  });

  it("says nothing once it ended unsigned, or when nothing was asked", () => {
    show("voided", asks);
    expect(section()).toBeNull();
    show("sent", null);
    expect(section()).toBeNull();
  });
});

describe("the page the client signs on", () => {
  const VIEW = {
    agreement: { id: "a1", title: "Engagement letter", status: "sent", sent_at: NOW, expires_at: null, completed_at: null, signing_order: false, content_hash: null, content: CONTENT, variables: { "Fee.Retainer": "$5,000" }, message: null },
    firm: { name: "Hale & Ortiz LLP", timezone: "America/New_York" },
    sender: "Rachel Lee",
    me: { id: "r1", name: "Marcus Hale", email: "marcus@example.com", role: "signer", role_key: "client", status: "sent", color: 0, turn: true },
    recipients: [{ id: "r1", name: "Marcus Hale", role: "signer", role_key: "client", status: "sent", color: 0, signing_order: 1, completed_at: null }],
    values: [],
    host: null,
  } as unknown as SigningView;
  const done = { ...VIEW, agreement: { ...VIEW.agreement, status: "completed", completed_at: NOW }, me: { ...VIEW.me, status: "signed" } } as SigningView;
  const request = (over: Partial<NonNullable<SigningRetainer["request"]>> = {}): SigningRetainer => ({
    amountCents: 250_000,
    dueInDays: 7,
    request: { status: "open", dueOn: "2026-12-21", leftCents: 250_000, payPath: "/pay/tok", ...over },
  });
  const open = (view: SigningView, retainer: SigningRetainer | null) => draw(<SigningPage token={"a".repeat(64)} view={view} retainer={retainer} />);
  const note = () => document.querySelector<HTMLElement>('section[aria-label="Retainer"]');
  const pay = () => [...document.querySelectorAll("a")].find((a) => a.textContent === "Pay the retainer");

  it("says before they sign that they'll be asked, how much and when, with nothing to pay yet", () => {
    open(VIEW, { amountCents: 250_000, dueInDays: 7, request: null });
    expect(note()!.textContent).toContain("A $2,500.00 retainer");
    expect(note()!.textContent).toContain("Once everyone has signed, Hale & Ortiz LLP asks you for it, due within 7 days of everyone signing.");
    expect(pay()).toBeUndefined();
  });

  it("once everyone has signed, is where they pay it", () => {
    open(done, request());
    expect(note()!.textContent).toContain("Your $2,500.00 retainer is due Dec 21, 2026");
    expect(pay()!.getAttribute("href")).toBe("/pay/tok");
    open(done, request({ leftCents: 100_000 }));
    expect(note()!.textContent).toContain("$1,000.00 of your $2,500.00 retainer is due");
  });

  it("offers nothing to pay once it's paid, on its way or canceled", () => {
    open(done, request({ status: "paid", leftCents: 0, payPath: null }));
    expect(note()!.textContent).toContain("is paid");
    open(done, request({ leftCents: 0, payPath: null }));
    expect(note()!.textContent).toContain("on its way");
    open(done, request({ status: "canceled", leftCents: 0, payPath: null }));
    expect(note()).toBeNull();
    expect(pay()).toBeUndefined();
    open(done, null);
    expect(note()).toBeNull();
  });

  it("on the firm's own device, sends them to whoever is hosting for the link", () => {
    open({ ...done, host: { name: "Rachel Lee", expires_at: NOW } }, request({ payPath: null }));
    expect(note()!.textContent).toContain("Rachel can give you the link to pay it.");
    expect(pay()).toBeUndefined();
  });
});
