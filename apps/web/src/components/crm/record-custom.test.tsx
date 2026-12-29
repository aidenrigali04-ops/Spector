// @vitest-environment jsdom
import type { CustomProperty } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { RecordCustom } from "@/server/crm/record-custom";

/*
 * The firm's own properties on a record: About shows the layout's, in its order, as their types read; each
 * edits where it is, checked as its type before it's sent; All properties lists every one in its group.
 * saveProperty is stood in for; property-actions.test.ts runs it against the database.
 */

const saveProperty = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty }));

const { AllProperties, CustomAbout } = await import("./record-custom");
const { EditableProperty, propertyDef } = await import("./properties");

const CLIENT = "00000000-0000-4000-8000-0000000000c1";
const def = (p: Partial<CustomProperty> & Pick<CustomProperty, "key" | "label" | "type">): CustomProperty => ({
  id: `def-${p.key}`,
  object: "client",
  options: [],
  group: "Custom properties",
  description: null,
  position: 0,
  archived: false,
  ...p,
});
const CUSTOM: RecordCustom = {
  defs: [
    def({ key: "deal_value", label: "Deal value", type: "money" }),
    def({ key: "tier", label: "Tier", type: "choice", options: [{ value: "gold", label: "Gold" }] }),
    def({ key: "referral", label: "Referred by", type: "text", group: "Intake", description: "Who sent them to us." }),
  ],
  about: ["tier", "deal_value"],
  values: { deal_value: 1250.5, tier: "gold" },
};
const MEMBERS = [{ id: "00000000-0000-4000-8000-0000000000d1", name: "Dana Okafor", email: null, role: "owner" }];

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

const shared = { object: "client" as const, id: CLIENT, custom: CUSTOM, members: MEMBERS, timeZone: "America/New_York", readOnly: false, onSaved: () => {} };

function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<TooltipProvider>{node}</TooltipProvider>));
  return host;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const byLabel = (label: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("button, input")].find((b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label);
  if (!found) throw new Error(`Nothing called ${label}`);
  return found;
};
const click = (el: HTMLElement) =>
  act(async () => {
    el.click();
    await tick();
  });
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const enter = (el: HTMLElement) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await tick();
  });
const labels = (host: ParentNode) => [...host.querySelectorAll("dt")].map((d) => d.textContent);

describe("the firm's own properties on a record", () => {
  it("About shows the layout's properties in its order, as their types read", () => {
    const host = render(
      <dl>
        <CustomAbout {...shared} />
      </dl>,
    );
    expect(labels(host)).toEqual(["Tier", "Deal value"]);
    expect(host.textContent).toContain("Gold");
    expect(host.textContent).toContain("$1,250.50");
    expect(host.textContent).not.toContain("Referred by");
  });

  it("edits a value where it is, checked as its type, and sends it as the database keeps it", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: 2000 });
    render(
      <dl>
        <CustomAbout {...shared} />
      </dl>,
    );
    await click(byLabel("Edit Deal value"));
    const field = byLabel("Deal value") as HTMLInputElement;
    expect(field.value).toBe("1250.50");

    type(field, "a lot");
    await enter(field);
    expect(document.body.textContent).toContain("Enter an amount in dollars, like 1,250.50.");
    expect(saveProperty).not.toHaveBeenCalled();

    type(field, "2,000");
    await enter(field);
    expect(saveProperty).toHaveBeenCalledWith({ object: "client", id: CLIENT, property: "properties.deal_value", expected: 1250.5, value: 2000 });
  });

  it("shows an archived option on a record that holds it, and offers it there only, marked", async () => {
    const retired = (value: string): RecordCustom => ({
      ...CUSTOM,
      defs: CUSTOM.defs.map((d) =>
        d.key === "tier"
          ? {
              ...d,
              options: [
                { value: "gold", label: "Gold", archived: true },
                { value: "silver", label: "Silver" },
              ],
            }
          : d,
      ),
      values: { ...CUSTOM.values, tier: value },
    });
    const offered = () => [...document.querySelectorAll("[role=option]")].map((o) => o.textContent);
    const host = render(
      <dl>
        <CustomAbout {...shared} custom={retired("gold")} />
      </dl>,
    );
    expect(host.textContent).toContain("Gold");
    await click(byLabel("Edit Tier"));
    expect(offered()).toEqual(["Gold Archived", "Silver", "Not set"]);

    act(() => root!.unmount());
    document.body.innerHTML = "";
    render(
      <dl>
        <CustomAbout {...shared} custom={retired("silver")} />
      </dl>,
    );
    await click(byLabel("Edit Tier"));
    expect(offered()).toEqual(["Silver", "Not set"]);
  });

  it("All properties opens into its search, and lists Spector's own and then each group, found by name", async () => {
    render(<AllProperties {...shared} name="Bellhaven Marine Supply Inc." choices={{ attorneys: [], practices: [] }} builtIn={[{ def: propertyDef("client", "source"), value: "Referral" }]} />);
    await click(byLabel("All properties"));
    const sheet = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(document.activeElement).toBe(byLabel("Search properties"));
    const groups = () => [...sheet.querySelectorAll("section")].map((s) => [s.getAttribute("aria-label"), ...labels(s)]);
    expect(groups()).toEqual([
      ["Client information", "Source"],
      ["Custom properties", "Deal value", "Tier"],
      ["Intake", "Referred by"],
    ]);
    expect(sheet.textContent).toContain("Who sent them to us.");

    type(byLabel("Search properties") as HTMLInputElement, "TIER");
    expect(groups()).toEqual([["Custom properties", "Tier"]]);
    type(byLabel("Search properties") as HTMLInputElement, "fax");
    expect(sheet.textContent).toContain("No property is called that.");
  });
});

describe("a note under a property", () => {
  const property = (value: string) => (
    <dl>
      <EditableProperty object="matter" id={CLIENT} def={propertyDef("matter", "number")} value={value} choices={{ attorneys: [], practices: [] }} timeZone="America/New_York" note={<p>Used on the old file too.</p>} />
    </dl>
  );
  const notes = (host: ParentNode) => [...host.querySelectorAll("dd")].slice(1).map((d) => d.textContent);

  it("is about the value the page read: it goes while that's edited, and once another is saved", async () => {
    saveProperty.mockResolvedValue({ ok: true, value: "2026-0009" });
    const host = render(property("2026-0004"));
    expect(notes(host)).toEqual(["Used on the old file too."]);

    const label = propertyDef("matter", "number").label;
    await click(byLabel(`Edit ${label}`));
    expect(notes(host)).toEqual([]);
    const field = byLabel(label) as HTMLInputElement;
    type(field, "2026-0009");
    await enter(field);
    expect(host.textContent).toContain("2026-0009");
    expect(notes(host)).toEqual([]);

    // The page has read the new value, and still says so of it.
    act(() => root!.render(<TooltipProvider>{property("2026-0009")}</TooltipProvider>));
    expect(notes(host)).toEqual(["Used on the old file too."]);
  });

  it("gives way to what went wrong with the property", async () => {
    saveProperty.mockResolvedValue({ ok: false, reason: "invalid", message: "Matter 2026-0009 already exists. Use another number." });
    const host = render(property("2026-0004"));
    const label = propertyDef("matter", "number").label;
    await click(byLabel(`Edit ${label}`));
    const field = byLabel(label) as HTMLInputElement;
    type(field, "2026-0009");
    await enter(field);
    expect(host.textContent).toContain("Matter 2026-0009 already exists.");
    expect(host.textContent).not.toContain("Used on the old file too.");
  });
});
