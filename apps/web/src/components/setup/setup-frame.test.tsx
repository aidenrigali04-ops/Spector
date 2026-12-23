// @vitest-environment jsdom
import { setupProgress } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

/*
 * The guided setup's frame: the step rail, the step's header and the footer that moves between steps, and the
 * one call that records setup as opened. The action is stood in for; setup/firm-setup.test.ts runs the real one.
 */

const actions = vi.hoisted(() => ({ startSetup: vi.fn(async () => ({ ok: true })), setChecklistHidden: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/app/(paper)/(app)/setup/actions", () => actions);
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { SetupFooter, SetupRail, MarkSetupStarted } = await import("./setup-frame");

const SOME = setupProgress({ profile: true, brand: false, data: true, team: false });

let root: Root | null = null;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  actions.startSetup.mockClear();
  notify.mockClear();
});

function mount(ui: React.ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root!.render(ui));
}

const links = () => [...document.querySelectorAll("a")].map((a) => [a.textContent?.trim(), a.getAttribute("href")]);

describe("the step rail", () => {
  it("lists the four steps in order, each a link, with the current one marked", () => {
    mount(<SetupRail firmName="Marrow & Lisle LLP" progress={SOME} current="brand" />);
    const nav = document.querySelector("nav[aria-label='Setup steps']")!;
    const items = [...nav.querySelectorAll("a")];
    expect(items.map((a) => a.getAttribute("href"))).toEqual(["/setup/profile", "/setup/brand", "/setup/data", "/setup/team"]);
    expect(items.map((a) => a.getAttribute("aria-current"))).toEqual([null, "step", null, null]);
  });

  it("says which steps are done, in words as well as the tick", () => {
    mount(<SetupRail firmName="Marrow & Lisle LLP" progress={SOME} current="brand" />);
    const items = [...document.querySelectorAll("nav[aria-label='Setup steps'] a")].map((a) => a.textContent);
    expect(items[0]).toContain("Firm profile");
    expect(items[0]).toContain(", done");
    expect(items[1]).not.toContain(", done");
    expect(items[2]).toContain(", done");
  });

  it("names the firm and counts what's done", () => {
    mount(<SetupRail firmName="Marrow & Lisle LLP" progress={SOME} current="brand" />);
    expect(document.body.textContent).toContain("Set up Marrow & Lisle LLP");
    expect(document.body.textContent).toContain("2 of 4 done");
  });
});

describe("the footer", () => {
  it("on the first step, offers no Back and skips a step that isn't done", () => {
    mount(<SetupFooter current="profile" done={false} />);
    expect(links()).toEqual([["Skip for now", "/setup/brand"]]);
  });

  it("goes back, and on to the next step by name once this one is done", () => {
    mount(<SetupFooter current="brand" done />);
    expect(links()).toEqual([
      ["Back", "/setup/profile"],
      ["Next: Bring in your clients", "/setup/data"],
    ]);
  });

  it("ends the last step at Home, done or not", () => {
    mount(<SetupFooter current="team" done={false} />);
    expect(links()).toEqual([
      ["Back", "/setup/data"],
      ["Go to Home", "/dashboard"],
    ]);
  });
});

describe("recording setup as opened", () => {
  it("records it once when it was never opened", () => {
    mount(<MarkSetupStarted started={false} />);
    expect(actions.startSetup).toHaveBeenCalledTimes(1);
  });

  it("does nothing when it was opened before", () => {
    mount(<MarkSetupStarted started />);
    expect(actions.startSetup).not.toHaveBeenCalled();
  });
});

describe("a hidden checklist", () => {
  it("is offered back from the rail", async () => {
    mount(<SetupRail firmName="Marrow & Lisle LLP" progress={SOME} current="brand" hidden />);
    const show = [...document.querySelectorAll("button")].find((b) => b.textContent === "Show it on Home")!;
    show.focus();
    await act(async () => show.click());
    expect(actions.setChecklistHidden).toHaveBeenCalledWith(false);
    expect(notify).toHaveBeenCalledWith("The checklist is back on Home.");
    // The note goes once the page refreshes; focus waits on the step you're on, not on the page.
    expect(document.activeElement?.getAttribute("aria-current")).toBe("step");
  });

  it("isn't mentioned while it shows", () => {
    mount(<SetupRail firmName="Marrow & Lisle LLP" progress={SOME} current="brand" />);
    expect(document.body.textContent).not.toContain("Show it on Home");
  });
});
