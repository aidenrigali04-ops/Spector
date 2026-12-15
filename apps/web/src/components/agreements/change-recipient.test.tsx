// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Changing a recipient once it's sent (Agreements, slice 13): the form says what will happen before it does (whose
 * link stops working, when the new person gets theirs), sends the change tidied, and says how it went. The action
 * is stood in for.
 */

const action = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: action }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));

const { ChangeRecipient, canChangeRecipient, changeNote } = await import("./change-recipient");
const { ShellContext } = await import("../shell/shell-context");

const AGREEMENT = "a9ee0000-0000-4000-8000-0000000000a1";
const ADA = { id: "a9ee0000-0000-4000-8000-0000000000b1", name: "Ada Moss", email: "ada@acme.example", role: "signer" as const, status: "sent" as const };

let host: HTMLDivElement;
let root: Root | null = null;
let done: ReturnType<typeof vi.fn<() => void>>;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  action.mockReset();
  notify.mockReset();
  refresh.mockReset();
  done = vi.fn<() => void>();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(recipient = ADA) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>
          <ChangeRecipient agreementId={AGREEMENT} recipient={recipient} onDone={done} />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
}

const field = (label: string) => {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent?.startsWith(label))!;
  return host.querySelector<HTMLInputElement>(`#${CSS.escape(l.htmlFor)}`)!;
};
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const submit = () =>
  act(async () => {
    host.querySelector("form")!.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
  });

describe("changing a recipient", () => {
  it("can change only someone still to act, while it's out for signature", () => {
    const now = new Date("2026-12-14T12:00:00Z");
    const open = { status: "viewed", expires_at: "2026-12-20T00:00:00Z" };
    expect(canChangeRecipient(open, { status: "pending" }, now)).toBe(true);
    expect(canChangeRecipient(open, { status: "viewed" }, now)).toBe(true);
    expect(canChangeRecipient(open, { status: "signed" }, now)).toBe(false);
    expect(canChangeRecipient(open, { status: "approved" }, now)).toBe(false);
    expect(canChangeRecipient({ status: "sent", expires_at: "2026-12-01T00:00:00Z" }, { status: "sent" }, now)).toBe(false);
    for (const status of ["draft", "completed", "voided", "declined", "expired"]) {
      expect(canChangeRecipient({ status, expires_at: null }, { status: "sent" }, now)).toBe(false);
    }
  });

  it("says what will happen, for each kind of change", () => {
    expect(changeNote(ADA, "Cy Park", "cy@acme.example")).toBe("The link sent to ada@acme.example stops working, and Cy Park gets a new one at cy@acme.example.");
    // The same person at a new address.
    expect(changeNote(ADA, "Ada Moss", "ada.moss@new.example")).toBe(
      "The link sent to ada@acme.example stops working, and Ada Moss gets a new one at ada.moss@new.example.",
    );
    expect(changeNote({ ...ADA, status: "pending" }, "Cy Park", "cy@acme.example")).toBe(
      "Nothing has gone to ada@acme.example yet. Cy Park gets a link at cy@acme.example when it's their turn.",
    );
    expect(changeNote(ADA, "Ada Moss-Reyes", " ADA@acme.example ")).toBe("Their name is corrected. The link they have keeps working.");
    expect(changeNote({ ...ADA, role: "cc" }, "", "cy@acme.example")).toBe("The new recipient gets the signed copy at cy@acme.example instead.");
  });

  it("starts from who they are, and changes nothing until something does", () => {
    render();
    expect(field("Name").value).toBe("Ada Moss");
    expect(field("Email").value).toBe("ada@acme.example");
    expect(button("Correct")!.disabled).toBe(true);
    // A new address for the same person: nothing in the text to worry about.
    type(field("Email"), "ada.moss@new.example");
    expect(button("Change")!.disabled).toBe(false);
    expect(host.textContent).toContain("Ada Moss gets a new one at ada.moss@new.example.");
    expect(host.textContent).not.toContain("revert it to a draft");
    // Someone else: the text may name Ada.
    type(field("Name"), "Cy Park");
    expect(host.textContent).toContain("The agreement's text stays as sent: if it names Ada Moss, revert it to a draft instead.");
  });

  it("sends the change tidied, and says the new link is ready to pass on", async () => {
    action.mockResolvedValue({ ok: true, data: { recipient_id: ADA.id, link: "new", in_app: false } });
    render();
    type(field("Name"), "  Cy   Park ");
    type(field("Email"), " cy@acme.example ");
    await submit();
    expect(action).toHaveBeenCalledWith("change_agreement_recipient", {
      agreement_id: AGREEMENT,
      recipient_id: ADA.id,
      name: "Cy Park",
      email: "cy@acme.example",
      reason: null,
    });
    expect(notify).toHaveBeenCalledWith("Changed to Cy Park: their link is ready to pass on");
    expect(done).toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps the form open with the refusal, and asks for a valid email before trying", async () => {
    render();
    // One the browser lets through (it checks for an @ itself) but that has nowhere to go.
    type(field("Email"), "cy@acme");
    await submit();
    expect(action).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Give a name and a valid email.");

    action.mockResolvedValue({ ok: false, error: "duplicate", message: "bo@acme.example is already on this agreement." });
    type(field("Email"), "bo@acme.example");
    type(field("Why"), "Wrong person");
    await submit();
    expect(action).toHaveBeenCalledWith("change_agreement_recipient", expect.objectContaining({ email: "bo@acme.example", reason: "Wrong person" }));
    expect(host.textContent).toContain("bo@acme.example is already on this agreement.");
    expect(done).not.toHaveBeenCalled();
  });

  it("closes on Escape or Cancel without changing anything", () => {
    render();
    act(() => field("Name").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(done).toHaveBeenCalledTimes(1);
    act(() => button("Cancel")!.click());
    expect(done).toHaveBeenCalledTimes(2);
    expect(action).not.toHaveBeenCalled();
  });
});
