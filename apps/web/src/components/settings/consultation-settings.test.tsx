// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Who takes consultations booked from the intake form, and for how long (Phase 3, Slice 2). Owners and admins change
 * it; everyone else sees it. The action is stood in for; intake-booking.test.ts runs the database's rule.
 */

const saveConsultations = vi.hoisted(() => vi.fn<(who: unknown, minutes: unknown) => Promise<{ ok: true } | { ok: false; message: string }>>(async () => ({ ok: true })));
vi.mock("@/app/(paper)/(app)/settings/brand/actions", () => ({ saveConsultations }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { ConsultationSettings } = await import("./consultation-settings");

const SAM = { id: "5eed0000-0000-4000-8000-000000005a77", name: "Sam Reyes" };
let root: Root | null = null;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.clearAllMocks();
});

function render(canEdit: boolean) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <ConsultationSettings view={{ consultWith: null, takenBy: "Dana Okafor", minutes: 30 }} members={[SAM]} canEdit={canEdit} />
      </TooltipProvider>,
    ),
  );
}

const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);

describe("consultation settings", () => {
  it("saves a new length, and only once something changed", async () => {
    render(true);
    expect(button("Save")?.disabled).toBe(true);
    await act(async () => button("45 min")!.click());
    await act(async () => button("Save")!.click());
    expect(saveConsultations).toHaveBeenCalledWith(null, 45);
    expect(notify).toHaveBeenCalledWith("Consultation settings saved");
  });

  it("says why a save was refused", async () => {
    saveConsultations.mockResolvedValueOnce({ ok: false, message: "Only owners and admins can change who takes consultations." });
    render(true);
    await act(async () => button("60 min")!.click());
    await act(async () => button("Save")!.click());
    expect(host.querySelector("[role=alert]")?.textContent).toBe("Only owners and admins can change who takes consultations.");
  });

  it("shows who takes them, and for how long, to someone who can't change it", () => {
    render(false);
    expect(host.textContent).toContain("Taken by Dana Okafor, 30 minutes.");
    expect(button("Save")).toBeUndefined();
  });
});
