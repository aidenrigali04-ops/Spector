// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { PropertyDefinition } from "@/server/crm/custom-properties";

/*
 * Settings, Properties as the firm's owners and admins use it: each kind's properties in their groups, the
 * archived ones apart, a sheet to create or edit one, and Archive with Undo. The actions are stood in for;
 * actions.test.ts runs the real ones against the database.
 */

const actions = vi.hoisted(() => ({
  createProperty: vi.fn(),
  updateProperty: vi.fn(),
  archiveProperty: vi.fn(),
  restoreProperty: vi.fn(),
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { PropertiesSettings } = await import("./properties-settings");

const at = "2026-12-08 10:00:00.123456+00";
const prop = (p: Partial<PropertyDefinition> & Pick<PropertyDefinition, "id" | "label" | "type">): PropertyDefinition => ({
  object: "client",
  key: p.label.toLowerCase().replace(/\W+/g, "_"),
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  updatedAt: at,
  updatedBy: "Dana Okafor",
  ...p,
});
const TIER = prop({ id: "00000000-0000-4000-8000-0000000000a1", label: "Billing tier", type: "choice", options: [{ value: "gold", label: "Gold" }, { value: "silver", label: "Silver" }] });
const REFERRAL = prop({ id: "00000000-0000-4000-8000-0000000000a2", label: "Referred by", type: "text", group: "Intake", description: "Who sent them to us." });
const OLD = prop({ id: "00000000-0000-4000-8000-0000000000a3", label: "Fax number", type: "text", archived: true });
const PARTNER = prop({ id: "00000000-0000-4000-8000-0000000000a4", label: "Relationship partner", type: "person", object: "matter" });
const PROPERTIES = { client: [TIER, REFERRAL, OLD], person: [], matter: [PARTNER] };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
});

function render(canManage = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <PropertiesSettings properties={PROPERTIES} canManage={canManage} />
      </TooltipProvider>,
    ),
  );
  return host;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
/** Buttons, tabs and radios by their name; a radio in a label (Radios) is named by the label's first line, not its hint. */
const nameOf = (b: HTMLElement) => (b.getAttribute("role") === "radio" ? b.closest("label")?.querySelector("span > span") : null)?.textContent?.trim() ?? b.textContent?.trim();
const buttons = (name: string) =>
  [...document.querySelectorAll<HTMLElement>("button, [role=tab], [role=radio]")].filter((b) => nameOf(b) === name || b.getAttribute("aria-label") === name);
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
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  const el = found?.htmlFor ? document.getElementById(found.htmlFor) : null;
  if (!el) throw new Error(`No field ${label}`);
  return el as HTMLInputElement;
};
const rows = () => [...document.querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");

describe("Settings, Properties", () => {
  it("lists a kind's properties in their groups, and keeps the archived ones apart", async () => {
    render();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain("Billing tier");
    expect(rows()[0]).toContain("Choice, 2 options");
    expect(rows()[1]).toContain("Referred by");
    expect(rows()[1]).toContain("Who sent them to us.");
    expect(rows()[1]).toContain("Intake");
    expect(document.body.textContent).not.toContain("Fax number");

    await click(button("Archived"));
    expect(rows()).toEqual([expect.stringContaining("Fax number")]);
    expect(buttons("Restore")).toHaveLength(1);

    await click(button("Matters"));
    expect(rows()).toEqual([expect.stringContaining("Relationship partner")]);
    await click(button("People"));
    expect(document.body.textContent).toContain("No people properties yet");
  });

  it("shows a member what the firm keeps, and nothing to change it with", () => {
    render(false);
    expect(rows()).toHaveLength(2);
    for (const name of ["Create property", "Edit", "Archive"]) expect(buttons(name)).toEqual([]);
    expect(document.body.textContent).toContain("Owners and admins change them.");
  });

  it("creates a choice property from the sheet, with its options", async () => {
    actions.createProperty.mockResolvedValue({ ok: true, property: prop({ id: "00000000-0000-4000-8000-0000000000b1", label: "Matter size", type: "choice" }) });
    render();
    await click(button("Create property"));
    expect(document.querySelector("[role=dialog]")?.textContent).toContain("Create property");
    type(field("Name"), "Matter size");
    await click(button("Choice"));
    const options = [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input[aria-label^='Option']")];
    expect(options).toHaveLength(2);
    type(options[0]!, "Small");
    type(options[1]!, "Large");
    await click(button("Add option"));
    type(document.querySelector<HTMLInputElement>("[role=dialog] input[aria-label='Option 3']")!, "  ");
    type(field("Group"), "Intake");
    const form = document.querySelector<HTMLFormElement>("[role=dialog] form")!;
    await act(async () => {
      form.requestSubmit();
      await tick();
    });
    expect(actions.createProperty).toHaveBeenCalledWith({
      object: "client",
      label: "Matter size",
      type: "choice",
      options: [{ label: "Small" }, { label: "Large" }],
      group: "Intake",
      description: "",
    });
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(notify).toHaveBeenCalledWith("Created Matter size");
  });

  it("keeps the cursor in the options as they're written: Add option and Enter go on to the next, Remove to a neighbour", async () => {
    render();
    await click(button("Create property"));
    await click(button("Choice"));
    const option = (n: number) => document.querySelector<HTMLInputElement>(`[role=dialog] input[aria-label='Option ${n}']`);
    /** Presses Enter in a field, and says whether the form was left to submit. */
    const enter = (el: HTMLElement) => {
      let submits = true;
      act(() => {
        submits = el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      });
      return submits;
    };

    await click(button("Add option"));
    expect(document.activeElement).toBe(option(3));

    act(() => option(1)!.focus());
    expect(enter(option(1)!)).toBe(false);
    expect(document.activeElement).toBe(option(2));

    type(option(3)!, "Large");
    act(() => option(3)!.focus());
    expect(enter(option(3)!)).toBe(false);
    expect(document.activeElement).toBe(option(4));

    // Enter in an empty last option is the way out: it submits, and adds nothing.
    expect(enter(option(4)!)).toBe(true);
    expect(option(5)).toBeNull();

    await click(button("Remove option 4"));
    expect(document.activeElement).toBe(option(3));
    await click(button("Remove option 1"));
    expect(document.activeElement).toBe(option(1));
  });

  it("edits a property against the version it opened, and says who changed it first", async () => {
    actions.updateProperty.mockResolvedValue({
      ok: false,
      reason: "changed",
      by: "Sam Reyes",
      message: "Sam Reyes changed this property after you opened it, so your change wasn't saved. Open it again to see theirs.",
    });
    render();
    await click(buttons("Edit")[0]!);
    expect(field("Name").value).toBe("Billing tier");
    // A property keeps its type: records may hold its values.
    expect(buttons("Text")).toEqual([]);
    const options = [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input[aria-label^='Option']")];
    expect(options.map((o) => o.value)).toEqual(["Gold", "Silver"]);
    type(options[0]!, "Gold plus");
    type(field("Name"), "Tier");
    const form = document.querySelector<HTMLFormElement>("[role=dialog] form")!;
    await act(async () => {
      form.requestSubmit();
      await tick();
    });
    expect(actions.updateProperty).toHaveBeenCalledWith({
      id: TIER.id,
      seen: at,
      label: "Tier",
      options: [{ label: "Gold plus", value: "gold" }, { label: "Silver", value: "silver" }],
      group: "Custom properties",
      description: "",
    });
    expect(document.querySelector("[role=dialog] [role=alert]")?.textContent).toContain("Sam Reyes changed this property after you opened it");
  });

  it("archives an option the property has rather than removing it, and restores it", async () => {
    actions.updateProperty.mockResolvedValue({ ok: true, property: TIER });
    render();
    await click(buttons("Edit")[0]!);
    const live = () => [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input[aria-label^='Option']")].map((o) => o.value);
    // A saved option is archived, so the records holding it keep it; only a new one is removed.
    expect(buttons("Remove option 1")).toEqual([]);
    await click(button("Archive option 1"));
    expect(live()).toEqual(["Silver"]);
    expect(document.querySelector("[role=dialog] [aria-label='Archived options']")?.textContent).toContain("Gold");
    expect(document.activeElement).toBe(document.querySelector("[role=dialog] input[aria-label='Option 1']"));
    // People can always choose one.
    expect(button("Archive option 1")).toHaveProperty("disabled", true);
    await click(button("Restore Gold"));
    expect(live()).toEqual(["Gold", "Silver"]);
    expect(document.activeElement).toBe(document.querySelector("[role=dialog] input[aria-label='Option 1']"));

    await click(button("Archive option 2"));
    await click(button("Add option"));
    expect(buttons("Remove option 2")).toHaveLength(1);
    const form = document.querySelector<HTMLFormElement>("[role=dialog] form")!;
    await act(async () => {
      form.requestSubmit();
      await tick();
    });
    expect(actions.updateProperty).toHaveBeenCalledWith(
      expect.objectContaining({ options: [{ label: "Gold", value: "gold" }, { label: "Silver", value: "silver", archived: true }] }),
    );
  });

  it("archives a property with Undo, which restores it", async () => {
    actions.archiveProperty.mockResolvedValue({ ok: true, property: { ...REFERRAL, archived: true } });
    actions.restoreProperty.mockResolvedValue({ ok: true, property: REFERRAL });
    render();
    await click(buttons("Archive")[1]!);
    expect(actions.archiveProperty).toHaveBeenCalledWith({ id: REFERRAL.id });
    expect(notify).toHaveBeenCalledWith("Archived Referred by", { undo: { run: expect.any(Function), done: "Referred by restored" } });
    const { undo } = notify.mock.calls[0]![1] as { undo: { run: () => Promise<boolean> } };
    await expect(undo.run()).resolves.toBe(true);
    expect(actions.restoreProperty).toHaveBeenCalledWith({ id: REFERRAL.id });
  });

  it("says why an archive was refused", async () => {
    actions.archiveProperty.mockResolvedValue({ ok: false, reason: "forbidden", message: "Only owners and admins change the firm's properties." });
    render();
    await click(buttons("Archive")[0]!);
    expect(notify).toHaveBeenCalledWith("Only owners and admins change the firm's properties.", { tone: "danger" });
  });
});
