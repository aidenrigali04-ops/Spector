// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { OnboardingSettings } from "@/server/agreements/onboarding";

/*
 * The firm's checklists after an engagement is signed (Agreements, slice 27), as an admin changes them: one whose
 * template was deleted. The page's other uses are in e2e/local-agreements-onboarding.spec.ts.
 */

const save = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/(paper)/(app)/agreements/onboarding-actions", () => ({
  saveOnboardingChecklist: save,
  saveOnboardingSettings: vi.fn(),
  deleteOnboardingChecklist: vi.fn(),
}));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn() }) }));
const { OnboardingSettingsPage } = await import("./onboarding-settings");

const item = { key: "hold", title: "Send the litigation hold", owner: "lead" as const, due_days: 2 };
const settings: OnboardingSettings = {
  canEdit: true,
  intakeOwnerId: null,
  engagementCategories: ["engagement"],
  members: [{ id: "u1", name: "Dana Okafor" }],
  templates: [{ id: "t1", name: "Engagement letter", category: "engagement" }],
  checklists: [{ id: "c1", practiceArea: null, template: { id: "gone", name: "Hourly engagement letter", deleted: true }, items: [item], version: 1 }],
  defaultItems: [item],
};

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
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

it("names a checklist whose template was deleted, says what it's still for, and keeps that template when it's saved", async () => {
  save.mockResolvedValue({ ok: true });
  act(() =>
    root.render(
      <TooltipProvider>
        <OnboardingSettingsPage settings={settings} practices={[]} />
      </TooltipProvider>,
    ),
  );
  expect(host.textContent).toContain("Hourly engagement letter");
  expect(host.textContent).toContain("That template was deleted. This still opens for agreements already made from it.");
  await act(async () => host.querySelector<HTMLElement>("[aria-label='Edit Hourly engagement letter']")!.click());
  const sheet = document.querySelector("[role=dialog]")!;
  expect([...sheet.querySelectorAll("[role=combobox]")].map((c) => c.textContent)).toContain("Hourly engagement letter (deleted)");
  await act(async () => sheet.querySelector("form")!.requestSubmit());
  expect(save).toHaveBeenCalledWith({ id: "c1", practiceArea: null, templateId: "gone", items: [item] });
});
