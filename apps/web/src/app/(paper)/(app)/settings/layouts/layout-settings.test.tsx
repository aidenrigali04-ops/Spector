// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { PropertyDefinition } from "@/server/crm/custom-properties";
import type { RecordLayout } from "@/server/crm/layouts";

/*
 * Settings, Record layouts as owners and admins use it: the About card's properties in order, moved, taken
 * off and put back, saved over the version opened, or the default put back. The actions are stood in for;
 * actions.test.ts runs the real ones against the database.
 */

const actions = vi.hoisted(() => ({ saveLayout: vi.fn(), resetLayout: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { LayoutSettings } = await import("./layout-settings");

const at = "2026-12-08 10:00:00.123456+00";
const prop = (p: Partial<PropertyDefinition> & Pick<PropertyDefinition, "key" | "label">): PropertyDefinition => ({
  id: `def-${p.key}`,
  object: "client",
  type: "text",
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  updatedAt: at,
  updatedBy: "Dana Okafor",
  ...p,
});
const TIER = prop({ key: "tier", label: "Billing tier", type: "choice" });
const DEAL = prop({ key: "deal_value", label: "Deal value", type: "money" });
const REFERRAL = prop({ key: "referral", label: "Referred by", group: "Intake" });
const FAX = prop({ key: "fax", label: "Fax number", archived: true });
const PROPERTIES = { client: [TIER, DEAL, REFERRAL, FAX], person: [], matter: [] };
const SAVED: RecordLayout = { properties: ["referral", "tier"], updatedAt: at, updatedBy: "Sam Reyes" };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
});

function render(layout: RecordLayout | null = null, canManage = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <LayoutSettings properties={PROPERTIES} layouts={{ client: layout, person: null, matter: null }} canManage={canManage} />
      </TooltipProvider>,
    ),
  );
  return host;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const buttons = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=tab]")].filter((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const button = (name: string) => {
  const found = buttons(name);
  if (!found.length) throw new Error(`No button ${name}`);
  return found[0]!;
};
const click = (el: HTMLElement) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 }));
    el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    el.click();
    await tick();
  });
/** The names listed in a list, by its label. */
const listed = (label: string) => [...document.querySelectorAll(`[aria-label="${label}"] li`)].map((li) => li.querySelector("[data-name]")?.textContent);
const ON = "On the About card";
const OFF = "Not on the About card";

describe("Settings, Record layouts", () => {
  it("with no layout saved, the card holds every live property in its group's order", () => {
    render();
    expect(listed(ON)).toEqual(["Billing tier", "Deal value", "Referred by"]);
    expect(listed(OFF)).toEqual([]);
    expect(document.body.textContent).toContain("every property, in its group's order");
    expect(document.body.textContent).not.toContain("Fax number");
    expect(buttons("Use the default")).toEqual([]);
  });

  it("moves, takes off and puts back properties, then saves the layout over the version opened", async () => {
    actions.saveLayout.mockResolvedValue({ ok: true, layout: { ...SAVED, properties: ["deal_value", "tier"] } });
    render();
    expect(button("Save layout").hasAttribute("disabled")).toBe(true);
    await click(button("Move Deal value up"));
    await click(button("Take Referred by off the About card"));
    expect(listed(ON)).toEqual(["Deal value", "Billing tier"]);
    expect(listed(OFF)).toEqual(["Referred by"]);
    await click(button("Put Referred by on the About card"));
    await click(button("Take Referred by off the About card"));

    await click(button("Save layout"));
    expect(actions.saveLayout).toHaveBeenCalledWith({ object: "client", properties: ["deal_value", "tier"], seen: null });
    expect(notify).toHaveBeenCalledWith("Saved the client layout");
  });

  it("keeps the keyboard on the property it moves, even when the button it used stops applying", async () => {
    render();
    const press = async (name: string) => {
      const b = button(name);
      act(() => b.focus());
      await click(b);
    };
    await press("Move Deal value up");
    expect(listed(ON)).toEqual(["Deal value", "Billing tier", "Referred by"]);
    expect(document.activeElement).toBe(button("Move Deal value down"));
    await press("Move Billing tier down");
    expect(document.activeElement).toBe(button("Move Billing tier up"));
    await press("Move Billing tier up");
    expect(listed(ON)).toEqual(["Deal value", "Billing tier", "Referred by"]);
    expect(document.activeElement).toBe(button("Move Billing tier up"));
    await press("Take Referred by off the About card");
    expect(document.activeElement).toBe(button("Put Referred by on the About card"));
    await press("Put Referred by on the About card");
    expect(document.activeElement).toBe(button("Take Referred by off the About card"));
  });

  it("shows a saved layout with who saved it, and puts the default back", async () => {
    actions.resetLayout.mockResolvedValue({ ok: true, layout: null });
    render(SAVED);
    expect(listed(ON)).toEqual(["Referred by", "Billing tier"]);
    expect(listed(OFF)).toEqual(["Deal value"]);
    expect(document.body.textContent).toContain("Saved by Sam Reyes");
    await click(button("Use the default"));
    expect(actions.resetLayout).toHaveBeenCalledWith({ object: "client", seen: at });
    expect(notify).toHaveBeenCalledWith("Put back the default client layout");
  });

  it("says who saved first, and keeps the change on screen", async () => {
    actions.saveLayout.mockResolvedValue({
      ok: false,
      reason: "changed",
      by: "Priya Natarajan",
      message: "Priya Natarajan changed this layout after you opened it, so your change wasn't saved. Open it again to see theirs.",
    });
    render(SAVED);
    await click(button("Put Deal value on the About card"));
    await click(button("Save layout"));
    expect(actions.saveLayout).toHaveBeenCalledWith({ object: "client", properties: ["referral", "tier", "deal_value"], seen: at });
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Priya Natarajan changed this layout");
    expect(listed(ON)).toEqual(["Referred by", "Billing tier", "Deal value"]);
  });

  it("shows a member the layout, and nothing to change it with", async () => {
    render(SAVED, false);
    expect(listed(ON)).toEqual(["Referred by", "Billing tier"]);
    expect([...document.querySelectorAll("li button")]).toEqual([]);
    expect(buttons("Save layout")).toEqual([]);
    expect(document.body.textContent).toContain("Owners and admins change them.");
    await click(button("People"));
    expect(document.body.textContent).toContain("No people properties yet");
  });
});
