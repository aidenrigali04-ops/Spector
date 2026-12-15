// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AgreementDetail, ApprovalState, Approver } from "@/server/agreements/queries";
import type { BodySaveStatus } from "./body-saves";

/*
 * Approval before sending (Agreements, slice 17): what holds Send back, asking (and asking again), the approver's
 * banner (approve, or ask for changes saying what), and what everyone else sees while it waits and after. The
 * actions are stood in for; the rules are the database's (packages/db/test/agreement-approvals.test.ts).
 */

const action = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const readState = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({
  agreementAction: action,
  approvalStateFor: readState,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}));

const { ApprovalBanner, approvalHold, AskApproval, canAskApproval, useApprovalAfterSaves } =
  await import("./approval");
const { ShellContext } = await import("../shell/shell-context");

const AGREEMENT = "a9ee0000-0000-4000-8000-0000000000a1";
const SAM = "a9ee0000-0000-4000-8000-0000000000c1";
const RACHEL = "a9ee0000-0000-4000-8000-0000000000c2";
const PRIYA = "a9ee0000-0000-4000-8000-0000000000c3";
const FINGERPRINT = "f".repeat(64);
const APPROVERS: Approver[] = [
  { user_id: RACHEL, name: "Rachel Lee", role: "owner" },
  { user_id: SAM, name: "Sam Ortiz", role: "attorney" },
];

const state = (over: Partial<ApprovalState> = {}): ApprovalState => ({
  status: "pending",
  requested_by: PRIYA,
  requested_by_name: "Priya Shah",
  approver_id: SAM,
  approver_name: "Sam Ortiz",
  note: null,
  decision_note: null,
  requested_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  decided_at: null,
  current: false,
  approver_can_decide: true,
  fingerprint: FINGERPRINT,
  mine: false,
  can_withdraw: false,
  ...over,
});
const agreement = (approval: ApprovalState, over: Partial<AgreementDetail> = {}) =>
  ({
    id: AGREEMENT,
    status: "draft",
    deleted_at: null,
    canSend: true,
    approval,
    approvers: APPROVERS,
    ...over,
  }) as AgreementDetail;

let host: HTMLDivElement;
let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  action.mockReset();
  notify.mockReset();
  refresh.mockReset();
  readState.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

const wrap = (node: React.ReactNode) => (
  <ShellContext.Provider value={{ notify } as never}>
    <TooltipProvider>{node}</TooltipProvider>
  </ShellContext.Provider>
);
function render(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(wrap(node)));
}
const button = (name: string) =>
  [...document.querySelectorAll("button")].filter((b) => b.textContent?.trim() === name).at(-1);
const click = async (el: HTMLElement | undefined) => {
  await act(async () => el!.click());
};
const typeIn = (el: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("what holds Send back", () => {
  it("is a request waiting, changes asked for, or a change since it was approved", () => {
    expect(approvalHold(state())).toBe("Waiting for Sam Ortiz to approve it.");
    expect(approvalHold(state({ mine: true }))).toBe(
      "It's waiting on your approval: approve it first.",
    );
    expect(approvalHold(state({ status: "changes", decision_note: "Use the 2026 rates." }))).toBe(
      "Sam Ortiz asked for changes. Ask again once it's changed.",
    );
    expect(approvalHold(state({ status: "approved", current: false }))).toBe(
      "It changed after Sam Ortiz approved it. Ask again.",
    );
    expect(approvalHold(state({ status: "approved", current: true }))).toBeNull();
    expect(approvalHold(state({ status: null }))).toBeNull();
    expect(approvalHold(state({ approver_can_decide: false }))).toBe(
      "Sam Ortiz can no longer approve it: withdraw the request.",
    );
  });

  it("leaves something to ask when nobody is asked, or the answer no longer holds it", () => {
    expect(canAskApproval(agreement(state({ status: null })))).toBe(true);
    expect(canAskApproval(agreement(state({ status: "changes" })))).toBe(true);
    expect(canAskApproval(agreement(state({ status: "approved", current: false })))).toBe(true);
    expect(canAskApproval(agreement(state()))).toBe(false);
    expect(canAskApproval(agreement(state({ status: "approved", current: true })))).toBe(false);
    expect(canAskApproval(agreement(state({ status: null }), { status: "sent" }))).toBe(false);
    expect(
      canAskApproval(agreement(state({ status: null }), { deleted_at: "2026-12-14T10:00:00Z" })),
    ).toBe(false);
  });
});

describe("asking", () => {
  it("names who approves it and what to look at, and says who was asked", async () => {
    action.mockResolvedValue({
      ok: true,
      data: { status: "pending", approver_id: SAM, approver_name: "Sam Ortiz" },
    });
    render(<AskApproval agreementId={AGREEMENT} approvers={APPROVERS} again={SAM} />);
    await click(button("Ask again"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("A change after they approve it asks again.");
    // Asking again: whoever was asked last time comes first.
    await typeIn(dialog.querySelector("textarea")!, "  Rates updated.  ");
    await click(button("Ask Sam"));
    expect(action).toHaveBeenCalledWith("request_agreement_approval", {
      agreement_id: AGREEMENT,
      approver_id: SAM,
      note: "Rates updated.",
    });
    expect(notify).toHaveBeenCalledWith("Asked Sam Ortiz to approve it.");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps the dialog open with the reason when it's refused, and reads the page again on a conflict", async () => {
    action.mockResolvedValue({
      ok: false,
      error: "conflict",
      message: "Already waiting for Rachel Lee to approve it.",
    });
    render(<AskApproval agreementId={AGREEMENT} approvers={APPROVERS} />);
    await click(button("Ask for approval"));
    await click(button("Ask Rachel"));
    expect(action).toHaveBeenCalledWith("request_agreement_approval", {
      agreement_id: AGREEMENT,
      approver_id: RACHEL,
      note: undefined,
    });
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(
      "Already waiting for Rachel Lee to approve it.",
    );
    expect(refresh).toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("can't be asked when there's no other lawyer who can open it", () => {
    render(<AskApproval agreementId={AGREEMENT} approvers={[]} />);
    expect(button("Ask for approval")!.disabled).toBe(true);
  });
});

describe("the approver's banner", () => {
  it("asks them to read it and approve it, of the version they saw", async () => {
    action.mockResolvedValue({ ok: true, data: { status: "approved", fingerprint: FINGERPRINT } });
    render(
      <ApprovalBanner
        agreement={agreement(state({ mine: true, note: "Rates as quoted to Ada?" }))}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("Priya Shah asked you to approve this before it's sent");
    expect(host.textContent).toContain("“Rates as quoted to Ada?”");
    await click(button("Approve"));
    expect(action).toHaveBeenCalledWith("decide_agreement_approval", {
      agreement_id: AGREEMENT,
      approve: true,
      note: undefined,
      fingerprint: FINGERPRINT,
    });
    expect(notify).toHaveBeenCalledWith("Approved. Priya is told it can be sent.");
  });

  it("asks for changes only with what to change", async () => {
    action.mockResolvedValue({ ok: true, data: { status: "changes", fingerprint: FINGERPRINT } });
    render(
      <ApprovalBanner agreement={agreement(state({ mine: true }))} timeZone="America/New_York" />,
    );
    await click(button("Ask for changes"));
    expect(button("Approve")).toBeUndefined();
    const send = button("Ask for changes")!;
    expect(send.disabled).toBe(true);
    await typeIn(host.querySelector("textarea")!, "Use the 2026 rates.");
    await click(button("Ask for changes"));
    expect(action).toHaveBeenCalledWith("decide_agreement_approval", {
      agreement_id: AGREEMENT,
      approve: false,
      note: "Use the 2026 rates.",
      fingerprint: FINGERPRINT,
    });
    expect(notify).toHaveBeenCalledWith("Sent your changes to Priya.");
  });

  it("says when it changed while they read it, and reads the page again", async () => {
    action.mockResolvedValue({
      ok: false,
      error: "conflict",
      message: "It changed while you were reading it: have another look first.",
    });
    render(
      <ApprovalBanner agreement={agreement(state({ mine: true }))} timeZone="America/New_York" />,
    );
    await click(button("Approve"));
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(
      "It changed while you were reading it: have another look first.",
    );
    expect(refresh).toHaveBeenCalled();
  });
});

describe("everyone else's banner", () => {
  it("says who it's waiting on, and offers Withdraw to whoever may take it back", async () => {
    render(
      <ApprovalBanner
        agreement={agreement(state({ note: "Rates as quoted?" }))}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("Waiting for Sam Ortiz to approve it");
    expect(host.textContent).toContain(
      "Asked by Priya Shah 2h ago. It can't be sent until they approve it.",
    );
    expect(button("Withdraw")).toBeUndefined();
    act(() => root!.unmount());
    root = null;
    host.remove();

    action.mockResolvedValue({ ok: true, data: { status: null } });
    render(
      <ApprovalBanner
        agreement={agreement(state({ can_withdraw: true }))}
        timeZone="America/New_York"
      />,
    );
    await click(button("Withdraw"));
    expect(action).toHaveBeenCalledWith("withdraw_agreement_approval", { agreement_id: AGREEMENT });
    expect(notify).toHaveBeenCalledWith("Withdrawn: Sam Ortiz no longer needs to approve it.");
  });

  it("says when the one asked can no longer answer, and what withdrawing brings back", async () => {
    action.mockResolvedValue({ ok: true, data: { status: "changes" } });
    render(
      <ApprovalBanner
        agreement={agreement(state({ approver_can_decide: false, can_withdraw: true }))}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("Sam Ortiz can no longer approve it");
    expect(host.textContent).toContain("until the request is withdrawn and someone else is asked.");
    expect(button("Approve")).toBeUndefined();
    await click(button("Withdraw"));
    expect(notify).toHaveBeenCalledWith("Withdrawn. The changes asked for before still stand.");
  });

  it("quotes the changes asked for and offers Ask again", () => {
    render(
      <ApprovalBanner
        agreement={agreement(
          state({
            status: "changes",
            decision_note: "Use the 2026 rates.",
            decided_at: new Date().toISOString(),
          }),
        )}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("Sam Ortiz asked for changes");
    expect(host.textContent).toContain("“Use the 2026 rates.”");
    expect(button("Ask again")).toBeDefined();
  });

  it("says it's approved and ready, until it changes", () => {
    const decided = new Date().toISOString();
    render(
      <ApprovalBanner
        agreement={agreement(state({ status: "approved", current: true, decided_at: decided }))}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("Approved by Sam Ortiz");
    expect(host.textContent).toContain("Ready to send as it is. Changing it asks again.");
    act(() => root!.unmount());
    root = null;
    host.remove();

    render(
      <ApprovalBanner
        agreement={agreement(state({ status: "approved", current: true, decided_at: decided }), {
          canSend: false,
        })}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("A lawyer can send it as it is.");
    act(() => root!.unmount());
    root = null;
    host.remove();

    render(
      <ApprovalBanner
        agreement={agreement(state({ status: "approved", current: false, decided_at: decided }))}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toContain("It changed after Sam Ortiz approved it");
    expect(button("Ask again")).toBeDefined();
  });

  it("doesn't call an approved draft ready while something still stops it going", () => {
    const approved = agreement(state({ status: "approved", current: true, decided_at: new Date(Date.now() - 3600_000).toISOString() }));
    render(<ApprovalBanner agreement={approved} timeZone="America/New_York" />);
    expect(host.textContent).toContain("Ready to send as it is.");
    act(() => root!.unmount());
    root = null;
    host.remove();
    render(<ApprovalBanner agreement={approved} problem="Client.Name is empty." timeZone="America/New_York" />);
    expect(host.textContent).toContain("It can't go out yet: Client.Name is empty. Changing it asks again.");
    expect(host.textContent).not.toContain("Ready to send");
  });

  it("shows nothing when nobody has asked, or once it's sent", () => {
    render(
      <ApprovalBanner agreement={agreement(state({ status: null }))} timeZone="America/New_York" />,
    );
    expect(host.textContent).toBe("");
    act(() => root!.unmount());
    root = null;
    host.remove();
    render(
      <ApprovalBanner
        agreement={agreement(state({ status: "approved", current: true }), { status: "sent" })}
        timeZone="America/New_York"
      />,
    );
    expect(host.textContent).toBe("");
  });
});

describe("after the text is saved", () => {
  let seen: ApprovalState | null = null;
  function Probe({ status, saved }: { status: BodySaveStatus; saved: ApprovalState }) {
    seen = useApprovalAfterSaves(AGREEMENT, saved, true, status);
    return null;
  }

  it("reads where it stands again, so an approval of the old text stops saying it's ready", async () => {
    const approved = state({ status: "approved", current: true });
    readState.mockResolvedValue(state({ status: "approved", current: false }));
    render(<Probe status="saved" saved={approved} />);
    expect(seen).toBe(approved);
    act(() => root!.render(wrap(<Probe status="saving" saved={approved} />)));
    expect(readState).not.toHaveBeenCalled();
    await act(async () => root!.render(wrap(<Probe status="saved" saved={approved} />)));
    expect(readState).toHaveBeenCalledWith(AGREEMENT);
    expect(seen).toMatchObject({ status: "approved", current: false });

    // The page's own newer reading wins once it's refreshed.
    const later = state({ status: "approved", current: true, decided_at: "2026-12-14T15:00:00Z" });
    act(() => root!.render(wrap(<Probe status="saved" saved={later} />)));
    expect(seen).toBe(later);
  });

  it("asks nothing when nobody has asked for an approval", async () => {
    const none = state({ status: null });
    render(<Probe status="saving" saved={none} />);
    await act(async () => root!.render(wrap(<Probe status="saved" saved={none} />)));
    expect(readState).not.toHaveBeenCalled();
    expect(seen).toBe(none);
  });
});
