// @vitest-environment jsdom
import type { BrandKit } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

const notify = vi.fn();
const saveBrandDraft = vi.fn();
const publishBrandKit = vi.fn();
const uploadBrandLogo = vi.fn();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("@/app/(paper)/(app)/settings/brand/actions", () => ({ saveBrandDraft, publishBrandKit, uploadBrandLogo }));
// next/font needs Next's compiler; the variables only matter in a browser.
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));

const { BrandKitForm } = await import("./brand-kit-form");

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const LOGO = "00000000-0000-4000-8000-0000000000f1";
const INITIAL: BrandKit = {
  color: "#2457f5",
  font: "instrument_sans",
  portalAddress: "marrow-lisle",
  senderName: "Marrow & Lisle LLP",
  replyTo: "",
  footerContact: "",
  privacyUrl: "",
  logoLight: null,
  logoDark: null,
};
const PUBLISHED = { ...INITIAL, at: "2026-12-10T15:00:00.000Z", by: "Dana Okafor" };

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
});

function render({
  initial = INITIAL,
  published = PUBLISHED as typeof PUBLISHED | null,
  canEdit = true,
  isFirm = true,
  portalDomain = "localhost:3000",
} = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <BrandKitForm
          initial={initial}
          published={published}
          canEdit={canEdit}
          roleLabel={canEdit ? "Owner" : "Attorney"}
          firmName="Marrow & Lisle LLP"
          timeZone="America/New_York"
          isFirm={isFirm}
          portalDomain={portalDomain}
        />
      </TooltipProvider>,
    ),
  );
}

function byLabel(text: string): HTMLInputElement {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent?.trim().startsWith(text));
  const el = label && (document.getElementById(label.htmlFor) as HTMLInputElement | null);
  if (!el) throw new Error(`no field labelled ${text}`);
  return el;
}
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function button(text: string): HTMLButtonElement {
  const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === text);
  if (!b) throw new Error(`no button ${text}`);
  return b;
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
  });
};
function byLabelRadio(name: string): HTMLInputElement {
  const radio = [...document.querySelectorAll<HTMLInputElement>("input[type=radio]")].find((r) => r.labels?.[0]?.textContent?.startsWith(name));
  if (!radio) throw new Error(`no font ${name}`);
  return radio;
}
const themes = () => [...document.querySelectorAll<HTMLElement>("[data-brand-theme]")];
const text = () => document.body.textContent ?? "";
function choose(variant: "light" | "dark", file: File) {
  const input = document.querySelector<HTMLInputElement>(`input[type=file][data-logo="${variant}"]`)!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  return act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("the brand kit form", () => {
  it("says when the brand was published and keeps both actions off until something changes", () => {
    render();
    expect(text()).toContain("Published Dec 10, 2026 by Dana Okafor");
    expect(button("Save draft").disabled).toBe(true);
    expect(button("Review and publish").disabled).toBe(true);
  });

  it("restyles every preview as the colour changes", () => {
    render();
    type(byLabel("Brand colour"), "#0f766e");
    expect(themes().length).toBeGreaterThan(0);
    for (const t of themes()) expect(t.style.getPropertyValue("--brand")).toBe("#0f766e");
    expect(text()).toContain("Unsaved changes");
    expect(button("Save draft").disabled).toBe(false);
  });

  it("offers the nearest readable shade for a colour too light, and applies it in one click", async () => {
    render();
    type(byLabel("Brand colour"), "#ffd400");
    expect(text()).toContain("This colour is too light to read on white");
    await click(button("Use #8c7500"));
    expect(byLabel("Brand colour").value).toBe("#8c7500");
    expect(text()).not.toContain("too light");
  });

  it("restyles the previews in the chosen font", async () => {
    render();
    await click(byLabel("Libre Baskerville"));
    for (const t of themes()) expect(t.style.getPropertyValue("--brand-font")).toContain("--font-brand-baskerville");
  });

  it("turns a typed portal address into one the portal can serve", () => {
    render();
    type(byLabel("Portal address"), "Smith Law");
    expect(byLabel("Portal address").value).toBe("smith-law");
    expect(text()).toContain("localhost:3000/portal/smith-law");
  });

  it("saves the draft against what the page showed, then says so", async () => {
    saveBrandDraft.mockResolvedValue({ ok: true, kit: { ...INITIAL, senderName: "Marrow & Lisle" } });
    render();
    type(byLabel("Sender name"), "Marrow & Lisle");
    await click(button("Save draft"));
    expect(saveBrandDraft).toHaveBeenCalledWith({ kit: { ...INITIAL, senderName: "Marrow & Lisle" }, seen: INITIAL });
    expect(notify).toHaveBeenCalledWith("Draft saved");
    expect(button("Save draft").disabled).toBe(true);
    expect(text()).toContain("Draft saved, not published");
  });

  it("puts a refused field's message under it and moves there", async () => {
    saveBrandDraft.mockResolvedValue({
      ok: false,
      reason: "taken",
      message: "Check the fields marked below.",
      errors: { portalAddress: "That portal address is taken. Try another." },
    });
    render();
    type(byLabel("Portal address"), "brandt");
    await click(button("Save draft"));
    expect(text()).toContain("That portal address is taken. Try another.");
    expect(byLabel("Portal address").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(byLabel("Portal address"));
  });

  it("compares the portal, an email and an invoice side by side, then publishes", async () => {
    publishBrandKit.mockResolvedValue({ ok: true, changed: true, kit: { ...INITIAL, color: "#0f766e" } });
    render();
    type(byLabel("Brand colour"), "#0f766e");
    await click(button("Review and publish"));
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect([...dialog.querySelectorAll("figure")].map((f) => f.getAttribute("aria-label"))).toEqual([
      "Portal preview",
      "Email preview",
      "Invoice preview",
    ]);
    expect(dialog.textContent).toContain("Changes: colour");
    await click(button("Publish brand"));
    expect(publishBrandKit).toHaveBeenCalledWith({ kit: { ...INITIAL, color: "#0f766e" }, seen: INITIAL });
    expect(notify).toHaveBeenCalledWith("Brand published");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("makes publishing the one primary action, on the page and in the review", async () => {
    render({ published: null });
    const primary = () => [...document.querySelectorAll("button")].filter((b) => b.className.includes("bg-cta"));
    expect(primary().map((b) => b.textContent?.trim())).toEqual(["Review and publish"]);
    await click(button("Review and publish"));
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(primary().filter((b) => dialog.contains(b)).map((b) => b.textContent?.trim())).toEqual(["Publish brand"]);
  });

  it("gives focus back to Review and publish when the review closes", async () => {
    render({ published: null });
    button("Review and publish").focus();
    await click(button("Review and publish"));
    await click(button("Keep editing"));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(document.activeElement).toBe(button("Review and publish"));
  });

  it("moves focus to the status line after publishing, since nothing is left to publish", async () => {
    publishBrandKit.mockResolvedValue({ ok: true, changed: true, kit: INITIAL });
    render({ published: null });
    await click(button("Review and publish"));
    await click(button("Publish brand"));
    await act(async () => new Promise((r) => setTimeout(r, 10)));
    expect(document.activeElement?.getAttribute("role")).toBe("status");
  });

  it("offers to publish a firm's first brand even before any change", () => {
    render({ published: null });
    expect(text()).toContain("Not published yet");
    expect(button("Review and publish").disabled).toBe(false);
  });

  it("uploads a chosen logo and shows it", async () => {
    uploadBrandLogo.mockResolvedValue({ ok: true, id: LOGO, kit: { ...INITIAL, logoLight: LOGO } });
    render();
    await choose("light", new File([new Uint8Array([137, 80, 78, 71])], "mark.png", { type: "image/png" }));
    const form = uploadBrandLogo.mock.calls[0]![0] as FormData;
    expect(form.get("variant")).toBe("light");
    expect((form.get("file") as File).name).toBe("mark.png");
    expect(document.querySelector(`img[src="/api/brand/assets/${LOGO}"]`)).not.toBeNull();
    // Stored with the draft already: nothing left to save.
    expect(button("Save draft").disabled).toBe(true);
  });

  it("shows the light-background logo on white even when the app is dark", () => {
    render();
    const [lightGround, darkGround] = [...document.querySelectorAll("span")]
      .filter((s) => s.textContent === "Drop a PNG or SVG here")
      .map((s) => s.parentElement as HTMLElement);
    expect(lightGround!.style.background).toBe("rgb(255, 255, 255)");
    expect(darkGround!.style.background).toBe("rgb(36, 87, 245)");
  });

  it("refuses a logo over 512 KB without uploading it", async () => {
    render();
    await choose("dark", new File([new Uint8Array(600_000)], "huge.png", { type: "image/png" }));
    expect(uploadBrandLogo).not.toHaveBeenCalled();
    expect(text()).toContain("Logos can be at most 512 KB. Export a smaller PNG, or an SVG.");
  });

  it("removes a logo as a change to save", async () => {
    render({ initial: { ...INITIAL, logoLight: LOGO }, published: { ...PUBLISHED, logoLight: LOGO } });
    await click(button("Remove logo for light backgrounds"));
    expect(document.querySelector(`img[src="/api/brand/assets/${LOGO}"]`)).toBeNull();
    expect(text()).toContain("Unsaved changes");
  });

  it("shows a reader the published brand without a form", () => {
    render({ canEdit: false });
    expect(document.querySelector("input, textarea")).toBeNull();
    expect(text()).toContain("Only owners and admins can change the brand.");
    expect(text()).toContain("Your role");
    expect(text()).toContain("Attorney");
    expect(themes().length).toBeGreaterThan(0);
  });

  it("shows what the server published, including another admin's saved change", async () => {
    publishBrandKit.mockResolvedValue({ ok: true, changed: true, kit: { ...INITIAL, color: "#7c3aed", font: "inter" } });
    render();
    await click(byLabelRadio("Inter"));
    await click(button("Review and publish"));
    await click(button("Publish brand"));
    expect(byLabel("Brand colour").value).toBe("#7c3aed");
    expect(themes()[0]!.style.getPropertyValue("--brand")).toBe("#7c3aed");
  });

  it("names the portal's address on this site, and says what a new one breaks", () => {
    render({ portalDomain: "spector.example" });
    expect(text()).toContain("Clients sign in at spector.example/portal/marrow-lisle once it's published.");
    expect(text()).not.toContain("localhost:3000");
    type(byLabel("Portal address"), "Marrow");
    expect(text()).toContain("Clients will sign in at spector.example/portal/marrow. Once you publish, the old address stops working");
  });

  it("takes a colour typed without # and doesn't call it wrong on leaving the field", () => {
    render();
    const field = byLabel("Brand colour");
    type(field, "0F766E");
    act(() => field.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(text()).not.toContain("Enter a colour as # and six hex digits");
    expect(field.value).toBe("#0f766e");
  });

  it("won't save the last good colour while the field shows one that isn't", async () => {
    render();
    type(byLabel("Brand colour"), "#0f76");
    await click(button("Save draft"));
    expect(saveBrandDraft).not.toHaveBeenCalled();
    expect(text()).toContain("Enter a colour as # and six hex digits");
  });

  it("puts an address refused during an upload under the address, not the logo", async () => {
    uploadBrandLogo.mockResolvedValue({
      ok: false,
      reason: "taken",
      message: "Check the fields marked below.",
      errors: { portalAddress: "That portal address is taken. Try another." },
    });
    render();
    await choose("light", new File([new Uint8Array([137, 80, 78, 71])], "mark.png", { type: "image/png" }));
    expect(text()).toContain("That portal address is taken. Try another.");
    expect(text()).not.toContain("Check the fields marked below.");
    expect(document.activeElement).toBe(byLabel("Portal address"));
  });

  it("says a personal workspace has no brand, with nothing to change", () => {
    render({ isFirm: false, published: null });
    expect(text()).toContain("Only a firm has a brand.");
    expect(document.querySelector("form")).toBeNull();
  });
});
