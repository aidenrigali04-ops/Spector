// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { BulkDraft } from "@/server/agreements/bulk";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { BulkSendDialog } from "./bulk-send-dialog";

/*
 * Bulk send (Agreements, slice 9): pick clients, make a draft for each, see which are ready, and a lawyer sends the
 * ready ones; the rest open to be finished. The actions and the client search are stood in for;
 * server/agreements/bulk.test.ts makes real drafts.
 */

const action = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: action }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
// The client search, as two buttons that pick a client each.
vi.mock("../docs/client-combobox", () => ({
  ClientCombobox: ({ onPick }: { onPick: (c: { id: string; name: string }) => void }) => (
    <div>
      <button type="button" onClick={() => onPick({ id: "c-bell", name: "Bellhaven Marine Supply Inc." })}>
        pick Bellhaven
      </button>
      <button type="button" onClick={() => onPick({ id: "c-ridge", name: "Ridgeway Holdings LLC" })}>
        pick Ridgeway
      </button>
    </div>
  ),
}));

const TEMPLATE = { id: "t-eng", name: "Engagement letter" } as AgreementTemplate;
const MADE: BulkDraft[] = [
  { client_id: "c-bell", client_name: "Bellhaven Marine Supply Inc.", agreement_id: "a-bell", title: "Engagement letter · Bellhaven", client_signer: "Marcus Hale", problems: [], exclusions: [] },
  {
    client_id: "c-ridge",
    client_name: "Ridgeway Holdings LLC",
    agreement_id: "a-ridge",
    title: "Engagement letter · Ridgeway",
    client_signer: null,
    problems: ["No recipient signs as client, who has fields to fill.", "Engagement.Scope is empty.", "Fee.Retainer is empty."],
    exclusions: [{ kind: "court", label: "Court orders and notices", why: "ESIGN excludes court orders." } as BulkDraft["exclusions"][number]],
  },
];

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  action.mockReset();
  notify.mockReset();
  refresh.mockReset();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(canSend: boolean) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <BulkSendDialog template={TEMPLATE} canSend={canSend} onClose={() => {}} />
      </TooltipProvider>,
    ),
  );
}
const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
const click = async (name: string) => {
  const b = button(name);
  if (!b) throw new Error(`no button "${name}"`);
  await act(async () => b.click());
  await settle();
};
const dialogText = () => document.querySelector('[role="dialog"]')?.textContent ?? "";

async function makeBoth() {
  await click("pick Bellhaven");
  await click("pick Ridgeway");
  await click("pick Bellhaven");
  action.mockResolvedValueOnce({ ok: true, data: { agreements: MADE } });
  await click("Make 2 drafts");
}

describe("sending one template to several clients", () => {
  it("makes a draft for each client picked, once each", async () => {
    render(true);
    expect(button("Make the draft")?.disabled).toBe(true);
    await click("pick Bellhaven");
    await click("pick Ridgeway");
    const picked = [...document.querySelectorAll('[aria-label="Picked clients"] li')].map((li) => li.textContent);
    expect(picked).toEqual(["Bellhaven Marine Supply Inc.", "Ridgeway Holdings LLC"]);
    act(() => (document.querySelector('[aria-label="Remove Ridgeway Holdings LLC"]') as HTMLButtonElement).click());
    expect([...document.querySelectorAll('[aria-label="Picked clients"] li')].map((li) => li.textContent)).toEqual(["Bellhaven Marine Supply Inc."]);
    await click("pick Ridgeway");
    action.mockResolvedValueOnce({ ok: true, data: { agreements: MADE } });
    await click("Make 2 drafts");
    expect(action).toHaveBeenCalledWith("create_agreements_for_clients", { template_id: "t-eng", client_ids: ["c-bell", "c-ridge"] });
    expect(dialogText()).toContain("2 drafts of “Engagement letter”");
    expect(dialogText()).toContain("Ready · Marcus Hale signs for the client");
    expect(dialogText()).toContain("No recipient signs as client, who has fields to fill. Engagement.Scope is empty. And 1 more.");
    expect(document.querySelector('a[href="/agreements/a-ridge"]')?.textContent).toBe("Finish");
    expect(dialogText()).toContain("May not be signable electronically: court orders and notices. Check it before sending.");
    expect(dialogText()).toContain("Each goes out in its own signing order.");
  });

  it("makes the drafts once, however often the button is pressed", async () => {
    render(true);
    await click("pick Bellhaven");
    let finish: (v: unknown) => void = () => {};
    action.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    const make = button("Make the draft")!;
    await act(async () => {
      make.click();
      make.click();
    });
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, data: { agreements: [MADE[0]] } }));
    await settle();
    expect(dialogText()).toContain("1 draft of “Engagement letter”");
  });

  it("isn't left stuck when Spector can't be reached", async () => {
    render(true);
    await click("pick Bellhaven");
    action.mockRejectedValueOnce(new Error("offline"));
    await click("Make the draft");
    expect(dialogText()).toContain("Spector couldn't be reached. Nothing was made; try again.");
    expect(button("Cancel")?.disabled).toBe(false);
  });

  it("sends only the ready ones, and points to the Outbox", async () => {
    render(true);
    await makeBoth();
    action.mockResolvedValueOnce({ ok: true, data: {} });
    await click("Send 1 ready");
    expect(action).toHaveBeenLastCalledWith("send_agreement", { agreement_id: "a-bell" });
    expect(action).toHaveBeenCalledTimes(2);
    expect(dialogText()).toContain("Sent to Marcus Hale");
    expect(notify).toHaveBeenCalledWith("Sent 1 agreement. Their links wait in the Outbox.");
    expect(document.querySelector('a[href="/agreements/outbox"]')).not.toBeNull();
    expect(button("Send 1 ready")).toBeUndefined();
  });

  it("says why one wasn't sent", async () => {
    render(true);
    await makeBoth();
    action.mockResolvedValueOnce({ ok: false, error: "invalid", message: "It's no longer a draft." });
    await click("Send 1 ready");
    expect(dialogText()).toContain("Not sent: It's no longer a draft.");
    expect(notify).not.toHaveBeenCalled();
    // It can be tried again.
    action.mockResolvedValueOnce({ ok: true, data: {} });
    await click("Send 1 remaining");
    expect(dialogText()).toContain("Sent to Marcus Hale");
    expect(notify).toHaveBeenCalledWith("Sent 1 agreement. Their links wait in the Outbox.");
  });

  it("leaves sending to a lawyer", async () => {
    render(false);
    await makeBoth();
    expect(button("Send 1 ready")).toBeUndefined();
    expect(dialogText()).toContain("A lawyer sends them: each is ready on its own page.");
  });

  it("says nothing was made when the lot is refused", async () => {
    render(true);
    await click("pick Ridgeway");
    action.mockResolvedValueOnce({ ok: false, error: "not_found", message: "One of those clients can't be found." });
    await click("Make the draft");
    expect(dialogText()).toContain("Nothing was made");
    expect(dialogText()).toContain("One of those clients can't be found.");
  });
});
