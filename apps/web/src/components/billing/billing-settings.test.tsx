// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { BillingSettings } from "@/lib/billing-settings";

/* Settings, Invoicing on screen (M5, Slice 5d). The action is stood in for; server/billing/settings.test.ts runs it. */
const { notify, saveBillingSettings } = vi.hoisted(() => ({ notify: vi.fn(), saveBillingSettings: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings/invoicing" }));
vi.mock("@/app/(paper)/(app)/settings/invoicing/actions", () => ({ saveBillingSettings }));
const { BillingSettingsForm, BillingSettingsList } = await import("./billing-settings");
const { BillingNav } = await import("./billing-nav");

const settings = (over: Partial<BillingSettings> = {}): BillingSettings => ({
  numberPrefix: "ML",
  startingNumber: 1,
  defaultTerms: "net_30",
  memo: "",
  footer: "",
  paymentInstructions: "Checks to Marrow & Lisle LLP.",
  trustPaymentInstructions: "",
  timeIncrementMinutes: 6,
  approvalRequired: true,
  remindersOn: false,
  reminderOffsets: [-3, 7],
  taxId: "",
  ...over,
});
const fresh = { year: 2026, sequence: 1, taken: false };
const taken = { year: 2026, sequence: 151, taken: true };

let root: Root;
let host: HTMLElement;
const show = (el: React.ReactNode) => act(async () => root.render(<TooltipProvider>{el}</TooltipProvider>));
const field = (label: string) => {
  const found = [...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label));
  return found ? (document.getElementById(found.htmlFor) as HTMLInputElement) : null;
};
const type = (label: string, value: string) =>
  act(async () => {
    const el = field(label)!;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const role = (name: string, text: string) => [...host.querySelectorAll<HTMLElement>(`[role="${name}"]`)].find((e) => (e.closest("label") ?? e.parentElement)!.textContent!.includes(text))!;
const click = (el: HTMLElement) => act(async () => el.click());
const save = () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Save settings")!;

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
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("the form", () => {
  it("shows the next number as it is typed, and saves only when something changed", async () => {
    await show(<BillingSettingsForm initial={settings()} next={fresh} emailOn />);
    expect(save().disabled).toBe(true);
    await type("Prefix", "ho");
    await type("First number", "73");
    expect(host.textContent).toContain("Your next invoice is HO-2026-0073.");
    const kept = settings({ numberPrefix: "HO", startingNumber: 73 });
    saveBillingSettings.mockResolvedValue({ ok: true, settings: kept, next: { ...fresh, sequence: 73 } });
    await click(save());
    expect(saveBillingSettings).toHaveBeenCalledWith({ settings: kept, seen: settings() });
    expect(notify).toHaveBeenCalledWith("Invoicing settings saved");
    expect(save().disabled).toBe(true);
  });

  it("has no first number once an invoice has taken one", async () => {
    await show(<BillingSettingsForm initial={settings()} next={taken} emailOn />);
    expect(field("First number")).toBeNull();
    expect(host.textContent).toContain("Your next invoice is ML-2026-0151.");
  });

  it("says what a new rounding and no approval would do, before saving", async () => {
    await show(<BillingSettingsForm initial={settings()} next={taken} emailOn />);
    expect(host.textContent).not.toContain("Drafts will be worked out again");
    await click(role("radio", "15 minutes"));
    expect(host.textContent).toContain("Drafts will be worked out again");
    await click(role("switch", "An attorney approves each invoice"));
    expect(host.textContent).toContain("Anyone who sees billing could finalize and send");
  });

  it("keeps what is typed while a save is on its way", async () => {
    await show(<BillingSettingsForm initial={settings()} next={taken} emailOn />);
    await type("Memo", "Thank you.");
    let answer!: (r: unknown) => void;
    saveBillingSettings.mockReturnValue(new Promise((done) => (answer = done)));
    await click(save());
    await type("To pay a retainer", "Checks to the Client Trust Account.");
    await act(async () => answer({ ok: true, settings: settings({ memo: "Thank you." }), next: taken }));
    expect(field("Memo")!.value).toBe("Thank you.");
    expect(field("To pay a retainer")!.value).toBe("Checks to the Client Trust Account.");
    expect(host.textContent).toContain("Unsaved changes");
    expect(save().disabled).toBe(false);
  });

  it("puts what the server refused on its field and goes to it", async () => {
    await show(<BillingSettingsForm initial={settings()} next={fresh} emailOn />);
    await type("Tax ID", "12");
    saveBillingSettings.mockResolvedValue({ ok: false, message: "Check the fields marked below.", errors: { taxId: "Enter the nine digits of the firm's tax ID, like 12-3456789." } });
    await click(save());
    expect(host.textContent).toContain("Enter the nine digits");
    expect(document.activeElement).toBe(field("Tax ID"));
    await type("Tax ID", "12-3456789");
    expect(host.textContent).not.toContain("Enter the nine digits");
  });

  it("reminder days open with the switch, and it says when no email can go", async () => {
    await show(<BillingSettingsForm initial={settings()} next={taken} emailOn={false} />);
    const day = () => role("checkbox", "3 days before it is due") as HTMLButtonElement;
    expect(day().disabled).toBe(true);
    await click(role("switch", "Send payment reminders"));
    expect(day().disabled).toBe(false);
    expect(day().getAttribute("aria-checked")).toBe("true");
    expect(host.textContent).toContain("Email isn't set up yet");
  });
});

it("someone who can't change them reads them", async () => {
  await show(<BillingSettingsList settings={settings({ remindersOn: true })} next={taken} />);
  expect(host.textContent).toContain("ML-2026-0151");
  expect(host.textContent).toContain("Net 30");
  expect(host.textContent).toContain("3 days before the due date, 7 days after the due date");
  expect(host.textContent).toContain("Only owners and admins can change these.");
  expect(host.querySelector("input, button, textarea")).toBeNull();
});

it("the billing tabs end with Settings, for whoever sees billing", async () => {
  await show(<BillingNav current="time" seesBilling />);
  expect(host.querySelector('a[href="/settings/invoicing"]')!.textContent).toBe("Settings");
  await show(<BillingNav current="time" seesBilling={false} />);
  expect(host.querySelector('a[href="/settings/invoicing"]')).toBeNull();
});
