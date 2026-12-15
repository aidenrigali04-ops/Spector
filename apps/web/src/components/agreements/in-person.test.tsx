// @vitest-environment jsdom
import { markupToDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { SigningView } from "@/server/agreements/signing";

/*
 * Signing in person (Agreements, slice 15): who it's offered for, the confirmation that says what happens before it
 * does, opening the signing page on this device, and that page saying who is hosting and asking for the device
 * back. The actions are stood in for; the rules are the database's (packages/db/test/agreement-in-person.test.ts).
 */

const action = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: action }));
vi.mock("@/app/(paper)/(sign)/sign/[token]/actions", () => ({
  finishSigning: vi.fn(),
  declineSigning: vi.fn(),
  signingPageOpened: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push, replace: vi.fn() }) }));

const { SignInPerson, canSignInPerson } = await import("./in-person");
const { SigningPage } = await import("./signing/signing-page");
const { ShellContext } = await import("../shell/shell-context");

const AGREEMENT = "a9ee0000-0000-4000-8000-0000000000a1";
const ADA = { id: "a9ee0000-0000-4000-8000-0000000000b1", name: "Ada Moss" };
const PATH = `/sign/${"b".repeat(64)}`;

let host: HTMLDivElement;
let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  action.mockReset();
  notify.mockReset();
  push.mockReset();
  refresh.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>{node}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
}
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const click = async (el: HTMLElement | undefined) => {
  await act(async () => el!.click());
};

describe("who can sign in person", () => {
  const open = { canSend: true, status: "sent" };
  const ada = { in_app: false, turn: true, role: "signer" as const };
  it("is a lawyer's agreement out for signature, for someone outside the firm whose turn it is", () => {
    expect(canSignInPerson(open, ada)).toBe(true);
    expect(canSignInPerson({ ...open, status: "viewed" }, { ...ada, role: "approver" })).toBe(true);
  });
  it("isn't for a colleague, a CC, someone not yet up, a paralegal or an agreement that isn't out", () => {
    expect(canSignInPerson(open, { ...ada, in_app: true })).toBe(false);
    expect(canSignInPerson(open, { ...ada, role: "cc" })).toBe(false);
    expect(canSignInPerson(open, { ...ada, turn: false })).toBe(false);
    expect(canSignInPerson({ ...open, canSend: false }, ada)).toBe(false);
    for (const status of ["draft", "completed", "declined", "voided", "expired"]) expect(canSignInPerson({ ...open, status }, ada)).toBe(false);
  });
});

describe("Sign in person", () => {
  it("says what happens first, then opens the signing page on this device", async () => {
    action.mockResolvedValue({ ok: true, data: { path: PATH, expires_at: "2026-12-14T19:00:00Z", recipient_id: ADA.id } });
    render(<SignInPerson agreementId={AGREEMENT} recipient={ADA} />);
    await click(button("Sign in person"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Sign in person with Ada Moss");
    expect(dialog.textContent).toContain("Nothing is sent to them, and the link they were sent keeps working.");
    expect(dialog.textContent).toContain("It stays open for two hours.");
    expect(action).not.toHaveBeenCalled();
    await click(button("Open for Ada Moss"));
    expect(action).toHaveBeenCalledWith("start_in_person_signing", { agreement_id: AGREEMENT, recipient_id: ADA.id });
    expect(push).toHaveBeenCalledWith(PATH);
  });

  it("says why when it can't open, and shows the agreement as it now is", async () => {
    action.mockResolvedValue({ ok: false, error: "conflict", message: "It isn't Ada Moss's turn yet: Sam Ortiz signs first." });
    render(<SignInPerson agreementId={AGREEMENT} recipient={ADA} />);
    await click(button("Sign in person"));
    await click(button("Open for Ada Moss"));
    expect(notify).toHaveBeenCalledWith("It isn't Ada Moss's turn yet: Sam Ortiz signs first.");
    expect(push).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("closes without starting anything", async () => {
    render(<SignInPerson agreementId={AGREEMENT} recipient={ADA} />);
    await click(button("Sign in person"));
    await click(button("Cancel"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(action).not.toHaveBeenCalled();
  });
});

describe("the signing page, opened in person", () => {
  const view = (status: "sent" | "signed", host: SigningView["host"]): SigningView => ({
    agreement: {
      id: AGREEMENT,
      title: "Engagement letter",
      status: "sent",
      sent_at: "2026-12-14T15:00:00Z",
      expires_at: null,
      completed_at: null,
      signing_order: true,
      content_hash: null,
      content: markupToDoc("# Engagement\n\n[[signature:client]] [[signature:guarantor]]"),
      variables: {},
      message: null,
    },
    firm: { name: "Hale & Ortiz LLP", timezone: "America/New_York" },
    sender: "Sam Ortiz",
    me: { id: ADA.id, name: "Ada Moss", email: "ada@acme.example", role: "signer", role_key: "client", status, color: 0, turn: true },
    recipients: [
      { id: ADA.id, name: "Ada Moss", role: "signer", role_key: "client", status, color: 0, signing_order: 1, completed_at: null },
      { id: "r-bo", name: "Bo Reyes", role: "signer", role_key: "guarantor", status: "pending", color: 1, signing_order: 2, completed_at: null },
    ],
    values: [],
    host,
  });
  const SAM = { name: "Sam Ortiz", expires_at: "2026-12-14T19:00:00Z" };

  it("says who is hosting while they sign", () => {
    render(<SigningPage token={"b".repeat(64)} view={view("sent", SAM)} />);
    expect(document.querySelector("header")!.textContent).toContain("In person with Sam Ortiz");
    expect(document.body.textContent).not.toContain("hand the device back");
  });

  it("asks for the device back once they've signed, with the way back to the agreement", () => {
    render(<SigningPage token={"b".repeat(64)} view={view("signed", SAM)} />);
    expect(document.body.textContent).toContain("You signed this agreement");
    expect(document.body.textContent).toContain("Please hand the device back to Sam Ortiz.");
    const back = [...document.querySelectorAll("a")].find((a) => a.textContent?.includes("For Sam: back to the agreement"));
    expect(back?.getAttribute("href")).toBe(`/agreements/${AGREEMENT}`);
  });

  it("is the usual page from their own link: no host, no way into the firm's Spector", () => {
    render(<SigningPage token={"b".repeat(64)} view={view("signed", null)} />);
    expect(document.body.textContent).not.toContain("In person");
    expect(document.body.textContent).not.toContain("hand the device back");
    expect([...document.querySelectorAll("a")].some((a) => a.getAttribute("href")?.startsWith("/agreements"))).toBe(false);
  });
});
