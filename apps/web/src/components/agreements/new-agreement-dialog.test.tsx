// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { AgreementTemplate } from "@/server/agreements/queries";
import { NewAgreementDialog } from "./new-agreement-dialog";

/*
 * New agreement opens at once, even before its templates come (a chat's /send-for-signature reads them on the
 * first press): the gallery holds their places, says it's loading to a screen reader, and fills in when they arrive.
 * A blank page comes first in it, and is filed as a template is.
 */

const agreementAction = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({
  agreementAction,
  clientForAgreement: async () => ({ client: { id: "c-1", name: "Bellhaven" }, matters: [], people: [] }),
}));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }) }));

const TEMPLATE = {
  id: "t-eng",
  name: "Engagement letter",
  description: "Scope, fees and who does the work.",
  category: "engagement",
  roles: [{ key: "client", kind: "signer", label: "Client" }],
  preview: ["Engagement letter", "We're glad to act for you."],
  source: "spector",
} as unknown as AgreementTemplate;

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

function show(templates: AgreementTemplate[] | null, initialClient?: { id: string; name: string }) {
  const tree = (
    <TooltipProvider>
      <NewAgreementDialog open onOpenChange={() => {}} templates={templates} initialTemplate={null} initialClient={initialClient as never} />
    </TooltipProvider>
  );
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() => root!.render(tree));
}

describe("New agreement before its templates come", () => {
  it("holds their places and says it's loading, then shows them", () => {
    show(null);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(dialog.querySelector('[role="status"]')?.textContent).toBe("Loading templates…");
    expect(dialog.querySelector('input[aria-label="Search templates"]')).toBeNull();

    show([TEMPLATE]);
    expect(dialog.querySelector('[aria-busy="true"]')).toBeNull();
    expect(dialog.querySelector('input[aria-label="Search templates"]')).not.toBeNull();
    expect(dialog.textContent).toContain("Engagement letter");
  });
});

describe("New agreement on a blank page", () => {
  const dialog = () => document.querySelector('[role="dialog"]')!;
  const cards = () => [...dialog().querySelectorAll<HTMLElement>("ul button")];
  const search = (words: string) =>
    act(() => {
      const box = dialog().querySelector<HTMLInputElement>('input[aria-label="Search templates"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, words);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("is the first card, steps aside for a search, and is made with no template", async () => {
    agreementAction.mockResolvedValue({ ok: true, data: { agreement_id: "ag-9" } });
    show([TEMPLATE, { ...TEMPLATE, id: "t-nda", name: "Mutual NDA" }], { id: "c-1", name: "Bellhaven" });
    expect(cards().map((c) => c.textContent)).toEqual([expect.stringMatching(/^Blank/), expect.stringContaining("Engagement letter"), expect.stringContaining("Mutual NDA")]);
    search("mutual");
    expect(cards()).toHaveLength(1);
    // What's in capitals stays in them.
    await act(async () => cards()[0]!.click());
    expect(dialog().querySelector("h2")!.textContent).toBe("New mutual NDA");
    await act(async () => [...dialog().querySelectorAll("button")].find((b) => b.textContent === "Templates")!.click());
    await act(async () => cards()[0]!.click());
    expect(dialog().querySelector("h2")!.textContent).toBe("New agreement");
    await act(async () => [...dialog().querySelectorAll("button")].find((b) => b.textContent === "Create agreement")!.click());
    expect(agreementAction).toHaveBeenCalledWith("create_agreement", expect.objectContaining({ template_id: null, client_id: "c-1" }));
  });
});
