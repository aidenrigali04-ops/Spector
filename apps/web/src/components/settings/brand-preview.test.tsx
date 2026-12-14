// @vitest-environment jsdom
import type { BrandKit } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { contrastRatio } from "@/lib/contrast";

// next/font needs Next's compiler; the variables only matter in a browser.
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));
const { BrandPreview } = await import("./brand-preview");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
});

// The darkest colour a kit may have is the one that only just reads on white: the hardest case for anything
// laid over it, and the lightest ground a preview uses besides white is its grey bars.
const KIT: BrandKit = {
  color: "#8c7500",
  font: "libre_baskerville",
  portalAddress: "marrow-lisle",
  senderName: "Marrow & Lisle LLP",
  replyTo: "office@marrowlisle.example",
  footerContact: "200 Harbor Street\n(555) 555-0142",
  privacyUrl: "https://marrowlisle.example/privacy",
  logoLight: null,
  logoDark: null,
};
const GREY_GROUND = "#f4f5f8";

function render(kind: "portal" | "email" | "invoice") {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<BrandPreview kind={kind} kit={KIT} firmName="Marrow & Lisle LLP" portalDomain="localhost:3000" />));
  return host;
}

describe("the brand previews", () => {
  it.each(["portal", "email", "invoice"] as const)("keep every fixed text colour readable in the %s", (kind) => {
    const host = render(kind);
    const fixed = new Set(
      [...host.querySelectorAll("*")].flatMap((el) => [...el.classList].map((c) => /^text-\[(#[0-9a-f]{6})\]$/.exec(c)?.[1]).filter(Boolean)),
    );
    expect(fixed.size).toBeGreaterThan(0);
    for (const hex of fixed) expect([hex, contrastRatio(hex!, GREY_GROUND)]).toEqual([hex, expect.toSatisfy((r: number) => r >= 4.5)]);
  });

  it("never lightens the brand colour under the white text it carries", () => {
    const host = render("portal");
    const lightened = [...host.querySelectorAll("*")].filter((el) => [...el.classList].some((c) => c.startsWith("bg-white/")));
    expect(lightened).toEqual([]);
  });
});
