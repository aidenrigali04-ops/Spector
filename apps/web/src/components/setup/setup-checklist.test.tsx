// @vitest-environment jsdom
import { setupProgress } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * The setup checklist under Home's composer: what is left, each step a link into the guide, and Hide. The action
 * is stood in for; setup/firm-setup.test.ts runs the real one.
 */

const actions = vi.hoisted(() => ({ setChecklistHidden: vi.fn(async () => ({ ok: true }) as { ok: true } | { ok: false; message: string }) }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/setup/actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { SetupChecklist } = await import("./setup-checklist");

const SOME = setupProgress({ profile: true, brand: false, data: true, team: false });

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  actions.setChecklistHidden.mockClear();
  notify.mockClear();
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(<TooltipProvider>{ui}</TooltipProvider>));
}

const section = () => document.querySelector("section[aria-labelledby='setup-checklist-title']");

describe("the setup checklist", () => {
  it("names the firm, counts what's done and links every step into the guide", () => {
    mount(<SetupChecklist firmName="Marrow & Lisle LLP" progress={SOME} />);
    expect(section()?.textContent).toContain("Set up Marrow & Lisle LLP");
    expect(section()?.textContent).toContain("2 of 4 done");
    const steps = [...section()!.querySelectorAll("li a")];
    expect(steps.map((a) => a.getAttribute("href"))).toEqual(["/setup/profile", "/setup/brand", "/setup/data", "/setup/team"]);
    expect(steps[0]?.textContent).toContain(", done");
    expect(steps[1]?.textContent).not.toContain(", done");
  });

  it("offers the next step as the way in", () => {
    mount(<SetupChecklist firmName="Marrow & Lisle LLP" progress={SOME} />);
    const go = [...section()!.querySelectorAll("a")].find((a) => a.textContent === "Continue setup");
    expect(go?.getAttribute("href")).toBe("/setup/brand");
  });

  it("hides for the firm, says where it went, and leaves the page", async () => {
    mount(<SetupChecklist firmName="Marrow & Lisle LLP" progress={SOME} />);
    const hide = document.querySelector<HTMLButtonElement>("button[aria-label='Hide the setup checklist']")!;
    await act(async () => hide.click());
    expect(actions.setChecklistHidden).toHaveBeenCalledWith(true);
    expect(section()).toBeNull();
    expect(notify).toHaveBeenCalledWith("Checklist hidden. Settings → Firm opens the setup guide.");
  });

  it("hands focus to the composer when it goes, so the keyboard isn't dropped on the page", async () => {
    const dock = document.createElement("div");
    dock.setAttribute("data-composer-dock", "");
    const composer = document.createElement("textarea");
    dock.append(composer);
    document.body.append(dock);
    mount(<SetupChecklist firmName="Marrow & Lisle LLP" progress={SOME} />);
    const hide = document.querySelector<HTMLButtonElement>("button[aria-label='Hide the setup checklist']")!;
    hide.focus();
    await act(async () => hide.click());
    expect(document.activeElement).toBe(composer);
  });

  it("stays when hiding fails, and says so", async () => {
    actions.setChecklistHidden.mockResolvedValueOnce({ ok: false, message: "Couldn't hide the checklist. Try again." });
    mount(<SetupChecklist firmName="Marrow & Lisle LLP" progress={SOME} />);
    await act(async () => document.querySelector<HTMLButtonElement>("button[aria-label='Hide the setup checklist']")!.click());
    expect(section()).not.toBeNull();
    expect(notify).toHaveBeenCalledWith("Couldn't hide the checklist. Try again.");
  });
});
