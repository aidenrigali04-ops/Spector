// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Access codes (Agreements, slice 16): the lawyer's control on a recipient (who it's offered for, a code tidied
 * and checked before it's sent, said once in the toast, changed or removed) and the page a link with a code opens
 * on (wrong tries counted down, a lock said as minutes left, the agreement once it's right). The actions are stood
 * in for; the rules are the database's (packages/db/test/agreement-access-codes.test.ts).
 */

const action = vi.hoisted(() => vi.fn());
const enter = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: action }));
vi.mock("@/app/(paper)/(sign)/sign/[token]/actions", () => ({ enterAccessCode: enter }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));

const { AccessCode, canRemoveAccessCode, canSetAccessCode, suggestCode } = await import("./access-code");
const { AccessPrompt } = await import("./signing/access-prompt");
const { ShellContext } = await import("../shell/shell-context");

const AGREEMENT = "a9ee0000-0000-4000-8000-0000000000a1";
const ADA = { id: "a9ee0000-0000-4000-8000-0000000000b1", name: "Ada Moss", access_code: false };
const TOKEN = "c".repeat(64);
const LOCK = { firm: "Hale & Ortiz LLP", name: "Ada", locked_until: null, minutes_left: null, tries_left: 5 };

let host: HTMLDivElement;
let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  for (const f of [action, enter, notify, refresh]) f.mockReset();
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
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const click = async (el: HTMLElement | undefined) => {
  await act(async () => el!.click());
};
const typeIn = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = async (form: HTMLFormElement) => {
  await act(async () => form.requestSubmit());
};

describe("who can have an access code", () => {
  const open = { canSend: true, status: "sent", expires_at: null };
  const ada = { in_app: false, role: "signer" as const, status: "sent" as const };
  it("is someone outside the firm still to sign, on a lawyer's draft or agreement out for signature", () => {
    expect(canSetAccessCode(open, ada)).toBe(true);
    expect(canSetAccessCode({ ...open, status: "draft" }, { ...ada, status: "pending" })).toBe(true);
    expect(canSetAccessCode(open, { ...ada, role: "approver", status: "viewed" })).toBe(true);
  });
  it("isn't a colleague, a CC, someone done, a paralegal, or a closed or expired agreement", () => {
    expect(canSetAccessCode(open, { ...ada, in_app: true })).toBe(false);
    expect(canSetAccessCode(open, { ...ada, role: "cc" })).toBe(false);
    expect(canSetAccessCode(open, { ...ada, status: "signed" })).toBe(false);
    expect(canSetAccessCode({ ...open, canSend: false }, ada)).toBe(false);
    expect(canSetAccessCode({ ...open, status: "completed" }, ada)).toBe(false);
    expect(canSetAccessCode({ ...open, expires_at: "2026-01-01T00:00:00Z" }, ada, new Date("2026-12-14T12:00:00Z"))).toBe(false);
  });
  it("can be removed from anyone while the agreement is open, by a lawyer", () => {
    expect(canRemoveAccessCode(open)).toBe(true);
    expect(canRemoveAccessCode({ ...open, status: "draft" })).toBe(true);
    expect(canRemoveAccessCode({ ...open, canSend: false })).toBe(false);
    expect(canRemoveAccessCode({ ...open, status: "voided" })).toBe(false);
  });
  it("suggests six digits, easy to say on the phone", () => {
    for (let i = 0; i < 20; i++) expect(suggestCode()).toMatch(/^\d{6}$/);
  });
});

describe("the lawyer's control", () => {
  it("saves a code tidied, says it once, and tells them to pass it on themselves", async () => {
    action.mockResolvedValue({ ok: true, data: { recipient_id: ADA.id, access_code: true } });
    render(<AccessCode agreementId={AGREEMENT} recipient={ADA} editable />);
    await click(button("Add access code"));
    expect(host.textContent).toContain("Tell Ada the code yourself, by phone or in person");
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Access code for Ada Moss"]')!;
    // Too short: said here, nothing sent.
    typeIn(input, "12");
    await submit(host.querySelector("form")!);
    expect(host.textContent).toContain("An access code is 6 to 20 letters or digits.");
    expect(action).not.toHaveBeenCalled();
    typeIn(input, "ab 12 cd");
    await submit(host.querySelector("form")!);
    expect(action).toHaveBeenCalledWith("set_agreement_access_code", { agreement_id: AGREEMENT, recipient_id: ADA.id, code: "AB12CD" });
    expect(notify).toHaveBeenCalledWith("Access code set. Tell Ada yourself: AB12CD");
    expect(refresh).toHaveBeenCalled();
  });

  it("fills in a suggested code to say", async () => {
    render(<AccessCode agreementId={AGREEMENT} recipient={ADA} editable />);
    await click(button("Add access code"));
    await click(button("Suggest"));
    expect(host.querySelector<HTMLInputElement>("input")!.value).toMatch(/^\d{6}$/);
  });

  it("shows a code is there without showing it, and changes or removes it", async () => {
    action.mockResolvedValue({ ok: true, data: { recipient_id: ADA.id, access_code: false } });
    render(<AccessCode agreementId={AGREEMENT} recipient={{ ...ADA, access_code: true }} editable />);
    expect(host.textContent).toContain("Opens with an access code");
    await click(button("Remove"));
    expect(action).toHaveBeenCalledWith("set_agreement_access_code", { agreement_id: AGREEMENT, recipient_id: ADA.id, code: null });
    expect(notify).toHaveBeenCalledWith("Removed the access code for Ada Moss");
    await click(button("Change"));
    expect(host.textContent).toContain("Anyone who entered the old one enters this one.");
    expect(button("Change code")).toBeDefined();
  });

  it("offers only Remove for a code on someone who can't have one now (they've joined the firm)", () => {
    render(<AccessCode agreementId={AGREEMENT} recipient={{ ...ADA, access_code: true }} editable={false} removable />);
    expect(button("Remove")).toBeDefined();
    expect(button("Change")).toBeUndefined();
  });

  it("is a note, not a control, for someone who can't change it", () => {
    render(<AccessCode agreementId={AGREEMENT} recipient={{ ...ADA, access_code: true }} editable={false} />);
    expect(host.textContent).toContain("Opens with an access code");
    expect(button("Change")).toBeUndefined();
    act(() => root!.unmount());
    root = null;
    render(<AccessCode agreementId={AGREEMENT} recipient={ADA} editable={false} />);
    expect(host.textContent).toBe("");
  });
});

describe("the page a link with a code opens on", () => {
  it("names the firm and them, and nothing of the agreement", () => {
    render(<AccessPrompt token={TOKEN} lock={LOCK} />);
    expect(host.querySelector("h1")!.textContent).toBe("Enter your access code");
    expect(host.textContent).toContain("Ada, Hale & Ortiz LLP gave you a code to open this agreement, by phone or in person.");
  });

  it("counts down wrong tries, then opens the agreement once it's right", async () => {
    enter.mockResolvedValueOnce({ ok: false, message: "That code doesn't match. 4 tries left.", lockedMinutes: null });
    render(<AccessPrompt token={TOKEN} lock={LOCK} />);
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Access code"]')!;
    typeIn(input, "0000");
    await submit(host.querySelector("form")!);
    expect(enter).toHaveBeenCalledWith(TOKEN, "0000");
    expect(host.textContent).toContain("That code doesn't match. 4 tries left.");
    expect(input.value).toBe("");
    enter.mockResolvedValueOnce({ ok: true });
    typeIn(input, "482193");
    await submit(host.querySelector("form")!);
    expect(refresh).toHaveBeenCalled();
  });

  it("says how long a lock has left, when it locks and when the page opens locked", async () => {
    enter.mockResolvedValueOnce({ ok: false, message: "Too many tries.", lockedMinutes: 15 });
    render(<AccessPrompt token={TOKEN} lock={LOCK} />);
    typeIn(host.querySelector<HTMLInputElement>("input")!, "0000");
    await submit(host.querySelector("form")!);
    expect(host.textContent).toContain("Try again in 15 minutes, or ask Hale & Ortiz LLP for the code.");
    act(() => root!.unmount());
    root = null;
    render(<AccessPrompt token={TOKEN} lock={{ ...LOCK, locked_until: "2026-12-14T15:01:00Z", minutes_left: 1 }} />);
    expect(host.textContent).toContain("Try again in 1 minute, or ask");
  });
});
