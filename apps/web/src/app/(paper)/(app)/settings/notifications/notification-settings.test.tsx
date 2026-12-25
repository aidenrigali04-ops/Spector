// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Settings, Notifications: a switch for each kind of notice, saved as it's flipped, and put back with a
 * message when it couldn't be. The action is stood in for; server/notifications.test.ts runs the real one.
 */

const actions = vi.hoisted(() => ({ savePreference: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { NotificationSettings } = await import("./notification-settings");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
});

function render() {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <NotificationSettings initial={{ mentions: true, assignments: false, follows: true, agreements: true, requests: true }} />
      </TooltipProvider>,
    ),
  );
}
const switches = () => [...document.querySelectorAll<HTMLButtonElement>("[role=switch]")];
const named = (name: string) => {
  const found = switches().find((s) => document.getElementById(s.getAttribute("aria-labelledby") ?? "")?.textContent === name);
  if (!found) throw new Error(`No switch ${name}`);
  return found;
};
const flip = (el: HTMLElement) =>
  act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });

describe("Settings, Notifications", () => {
  it("shows each kind as the person left it, described", () => {
    render();
    expect(switches().map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "false", "true", "true", "true"]);
    expect(named("Mentions").getAttribute("aria-checked")).toBe("true");
    expect(document.getElementById(named("Records you follow").getAttribute("aria-describedby")!)?.textContent).toContain("you follow");
    expect(document.getElementById(named("Agreements").getAttribute("aria-describedby")!)?.textContent).toContain("Everyone has signed");
  });

  it("saves a switch as it's flipped", async () => {
    actions.savePreference.mockResolvedValue({ ok: true });
    render();
    await flip(named("Mentions"));
    expect(actions.savePreference).toHaveBeenCalledWith({ kind: "mentions", on: false });
    expect(named("Mentions").getAttribute("aria-checked")).toBe("false");
    expect(notify).not.toHaveBeenCalled();
  });

  it("puts a switch back, and says so, when it couldn't be saved", async () => {
    actions.savePreference.mockResolvedValue({ ok: false });
    render();
    await flip(named("Assignments"));
    expect(actions.savePreference).toHaveBeenCalledWith({ kind: "assignments", on: true });
    expect(named("Assignments").getAttribute("aria-checked")).toBe("false");
    expect(notify).toHaveBeenCalledWith("Couldn't save that. Try again.");
  });
});
