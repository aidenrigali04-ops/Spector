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
 */

vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction: vi.fn(), clientForAgreement: vi.fn() }));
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

function show(templates: AgreementTemplate[] | null) {
  const tree = (
    <TooltipProvider>
      <NewAgreementDialog open onOpenChange={() => {}} templates={templates} initialTemplate={null} />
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
