// @vitest-environment jsdom
import { markupToDoc } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { SigningView } from "@/server/agreements/signing";
import { SigningPage } from "./signing-page";

/*
 * A dropdown on the signing page (Agreements, slice 11): one with choices is a list to pick from, asking with its
 * label until they choose (an optional one can go back to no answer); one without choices is typed. What they pick
 * is what Finish sends; the database checks it's one of the choices (packages/db/test/agreement-dropdowns.test.ts).
 */

const finishSigning = vi.hoisted(() => vi.fn(async () => ({ ok: true as const, data: { status: "completed", opened: 0 } })));
vi.mock("@/app/(paper)/(sign)/sign/[token]/actions", () => ({
  finishSigning,
  declineSigning: vi.fn(),
  signingPageOpened: vi.fn(async () => {}),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const BODY = "# Fees\n\n[[dropdown:client:Billing=Monthly|Quarterly]] [[dropdown?:client:Referral=Web|A friend]] [[dropdown:client:Notes]]";
const TOKEN = "a".repeat(64);
const VIEW: SigningView = {
  agreement: {
    id: "ag-1",
    title: "Fee schedule",
    status: "sent",
    sent_at: "2026-12-14T15:00:00Z",
    expires_at: null,
    completed_at: null,
    signing_order: true,
    content_hash: null,
    content: markupToDoc(BODY),
    variables: {},
    message: null,
  },
  firm: { name: "Hale & Ortiz LLP", timezone: "America/New_York" },
  sender: "Rachel Lee",
  me: { id: "r-ada", name: "Ada Moss", email: "ada@acme.example", role: "signer", role_key: "client", status: "sent", color: 0, turn: true },
  recipients: [{ id: "r-ada", name: "Ada Moss", role: "signer", role_key: "client", status: "sent", color: 0, signing_order: 1, completed_at: null }],
  values: [],
  host: null,
};

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render() {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <SigningPage token={TOKEN} view={VIEW} />
      </TooltipProvider>,
    ),
  );
}

const select = (label: string) => document.querySelector<HTMLSelectElement>(`select[aria-label^="${label}"]`)!;
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name)!;
const choose = (el: HTMLSelectElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
const typeIn = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("a dropdown on the signing page", () => {
  it("is a list of its choices, asking with its label until they pick one; without choices it's typed", async () => {
    render();
    const billing = select("Billing");
    expect(billing.getAttribute("aria-label")).toBe("Billing, required");
    expect([...billing.options].map((o) => [o.value, o.textContent, o.disabled])).toEqual([
      ["", "Billing", true],
      ["Monthly", "Monthly", false],
      ["Quarterly", "Quarterly", false],
    ]);
    // An optional one can go back to no answer.
    expect(select("Referral").options[0]!.disabled).toBe(false);
    // Notes has no choices: a line to type.
    expect(document.querySelector('select[aria-label^="Notes"]')).toBeNull();
    const notes = document.querySelector<HTMLInputElement>('input[aria-label="Notes, required"]')!;
    expect(notes).not.toBeNull();
    // Nothing is live until they agree and start.
    expect(billing.disabled).toBe(true);

    await act(async () => document.querySelector<HTMLButtonElement>('button[role="checkbox"]')!.click());
    await act(async () => button("Start signing").click());
    expect(select("Billing").disabled).toBe(false);
    // The button names the next one to fill; it finishes only once every required one is.
    expect(button("Choose: Billing")).toBeDefined();
    expect(button("Finish signing")).toBeUndefined();

    choose(select("Billing"), "Quarterly");
    expect(button("Fill in: Notes")).toBeDefined();
    typeIn(notes, "By wire");
    expect(host.textContent).toContain("2 of 2 done");
    expect(host.textContent).toContain("1 optional box is empty.");
    await act(async () => button("Finish signing").click());
    expect(finishSigning).toHaveBeenCalledWith(TOKEN, { "dropdown-client-1": "Quarterly", "dropdown-client-3": "By wire" }, true);
  });
});
