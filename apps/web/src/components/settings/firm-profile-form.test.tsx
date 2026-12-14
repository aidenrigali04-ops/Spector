// @vitest-environment jsdom
import { firmTimeZones, type FirmProfile } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

/*
 * Settings, Firm: the firm profile as a form for owners and admins, and as a read-only list for everyone else.
 * The save action is stood in for; settings/firm/firm-profile.test.ts runs the real one.
 */

const actions = vi.hoisted(() => ({ saveFirmProfile: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/settings/firm/actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { FirmProfileForm } = await import("./firm-profile-form");

const SAVED: FirmProfile = {
  name: "Marrow & Lisle LLP",
  timezone: "America/New_York",
  size: "11_50",
  states: ["NJ", "NY"],
  practiceAreas: ["business", "employment", "estate_planning", "litigation"],
  feeModels: ["hourly", "flat", "contingency"],
  newMatterAccess: "team",
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // Radix measures its radio group; jsdom has nothing to measure.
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

function render(canEdit = true, initial: FirmProfile = SAVED, zones: readonly string[] = firmTimeZones()) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <FirmProfileForm initial={initial} canEdit={canEdit} roleLabel={canEdit ? "Owner" : "Attorney"} zones={zones} />
      </TooltipProvider>,
    ),
  );
}

const byLabel = (text: string) => {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(text));
  const el = label && document.getElementById(label.htmlFor);
  if (!el) throw new Error(`No field labelled ${text}`);
  return el as HTMLInputElement;
};
const button = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`No button ${name}`);
  return found;
};
const pressed = (group: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(`[aria-label="${group}"] button[aria-pressed=true]`)].map((b) => b.textContent?.trim());
const chips = () => [...document.querySelectorAll('[data-state-chip]')].map((c) => c.textContent?.trim());
const save = () => button("Save profile");

/** Types into a field the way React hears it. */
function type(el: HTMLInputElement, text: string) {
  act(() => {
    el.focus();
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const key = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
const click = (el: HTMLElement) => act(() => el.click());
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

describe("the firm profile form", () => {
  it("shows the saved profile", () => {
    render();
    expect(byLabel("Firm name").value).toBe("Marrow & Lisle LLP");
    expect(byLabel("Time zone").value).toBe("New York");
    expect(document.querySelector('[aria-label="Size"] [data-state=on]')?.textContent).toBe("11–50");
    expect(chips()).toEqual(["New Jersey", "New York"]);
    expect(pressed("Practice areas")).toEqual(["Business law", "Employment", "Estate planning", "Litigation"]);
    expect(pressed("Fee models")).toEqual(["Hourly", "Flat fee", "Contingency"]);
    expect(document.querySelector<HTMLButtonElement>('[aria-label="New matters"] [role=radio][aria-checked=true]')?.closest("label")?.textContent).toContain("Team only");
  });

  it("keeps Save off until something changes", () => {
    render();
    expect(save().disabled).toBe(true);
    click(button("Tax"));
    expect(save().disabled).toBe(false);
    click(button("Tax"));
    expect(save().disabled).toBe(true);
  });

  it("saves what changed against what it showed, then says so", async () => {
    actions.saveFirmProfile.mockImplementation(async ({ profile }: { profile: FirmProfile }) => ({ ok: true, profile }));
    render();
    click(button("Tax"));
    click(button("Retainer"));
    click(save());
    await settle();
    expect(actions.saveFirmProfile).toHaveBeenCalledWith({
      profile: { ...SAVED, practiceAreas: ["business", "employment", "estate_planning", "litigation", "tax"], feeModels: ["hourly", "flat", "contingency", "retainer"] },
      seen: SAVED,
    });
    expect(notify).toHaveBeenCalledWith("Firm profile saved");
    // What was saved is now what the page shows: nothing left to save.
    expect(save().disabled).toBe(true);
  });

  it("adds a state from the list and removes one by its chip", () => {
    render();
    const states = byLabel("States");
    type(states, "cali");
    key(states, "Enter");
    expect(chips()).toEqual(["California", "New Jersey", "New York"]);
    expect(states.value).toBe("");
    click(button("Remove New Jersey"));
    expect(chips()).toEqual(["California", "New York"]);
  });

  it("renders no options until a list opens, so the server's clock never meets the browser's", () => {
    render();
    // Each time zone's offset depends on the moment and the runtime; drawn closed on the server, it wouldn't match.
    expect(document.querySelectorAll("[role=option]")).toHaveLength(0);
  });

  it("finds a time zone by its city", () => {
    render();
    const zone = byLabel("Time zone");
    type(zone, "chicago");
    expect(document.querySelector('[role=listbox] [role=option][aria-selected=true]')?.textContent).toContain("Chicago");
    key(zone, "Enter");
    expect(zone.value).toBe("Chicago");
    expect(save().disabled).toBe(false);
  });

  it("offers only the time zones the server gave it", () => {
    render(true, SAVED, ["UTC", "America/New_York", "America/Chicago"]);
    const zone = byLabel("Time zone");
    type(zone, "los");
    expect(document.querySelectorAll("[role=listbox] [role=option]")).toHaveLength(0);
    type(zone, "chi");
    expect(document.querySelectorAll("[role=listbox] [role=option]")).toHaveLength(1);
  });

  it("puts a returned error under its field and moves there", async () => {
    actions.saveFirmProfile.mockResolvedValue({ ok: false, reason: "invalid", message: "Check the fields marked below.", errors: { name: "Add the firm's name" } });
    render();
    type(byLabel("Firm name"), " ");
    click(save());
    await settle();
    const name = byLabel("Firm name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(name.getAttribute("aria-describedby")!)?.textContent).toBe("Add the firm's name");
    expect(document.activeElement).toBe(name);
    expect(notify).not.toHaveBeenCalled();
  });

  it("says why a save was refused", async () => {
    actions.saveFirmProfile.mockResolvedValue({ ok: false, reason: "forbidden", message: "Only owners and admins can change the firm's profile." });
    render();
    click(button("Tax"));
    click(save());
    await settle();
    expect(document.querySelector("[role=alert]")?.textContent).toBe("Only owners and admins can change the firm's profile.");
  });

  it("shows a reader the profile without a form", () => {
    render(false);
    expect(document.querySelector("input, form")).toBeNull();
    const text = document.body.textContent ?? "";
    expect(text).toContain("Marrow & Lisle LLP");
    expect(text).toContain("New Jersey, New York");
    expect(text).toContain("Business law, Employment, Estate planning, Litigation");
    expect(text).toContain("Team only");
    expect(text).toContain("Your roleAttorney");
    expect(text).toContain("Only owners and admins can change these.");
  });
});
