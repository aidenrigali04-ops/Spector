// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MODULE_SCREENS } from "./index";
import { CONSENT_LINE } from "./meetings-screen";
import { NOT_BUILT, PREVIEW_TEXT } from "./shared";

const SLUGS = [
  "documents",
  "templates",
  "agents",
  "review-tables",
  "agreements",
  "invoicing",
  "calendar",
  "email",
  "messages",
  "meetings",
];

const PROVIDER_NAMES = /claude|anthropic|gemini|openai|gpt|lyxe|fyse|sylis|anton/i;

function render(slug: string): HTMLElement {
  const Screen = MODULE_SCREENS[slug];
  if (!Screen) throw new Error(`no screen for ${slug}`);
  const root = document.createElement("div");
  root.innerHTML = renderToString(createElement(Screen));
  return root;
}

describe("shown module screens", () => {
  it("has a screen for every planned slug and nothing else", () => {
    expect(Object.keys(MODULE_SCREENS).sort()).toEqual([...SLUGS].sort());
  });

  describe.each(SLUGS)("%s", (slug) => {
    it("renders under the Preview banner with exactly one h1", () => {
      const root = render(slug);
      const note = root.querySelector('[role="note"]');
      expect(note?.textContent).toBe(PREVIEW_TEXT);
      expect(root.querySelectorAll("h1")).toHaveLength(1);
      expect(root.querySelector("h1")?.textContent?.trim()).not.toBe("");
    });

    it("names no model or provider", () => {
      const root = render(slug);
      expect(root.textContent ?? "").not.toMatch(PROVIDER_NAMES);
      const attrs = [...root.querySelectorAll("[title], [aria-label], [placeholder]")].flatMap((el) =>
        ["title", "aria-label", "placeholder"].map((a) => el.getAttribute(a) ?? ""),
      );
      expect(attrs.join(" ")).not.toMatch(PROVIDER_NAMES);
    });

    it("has one primary action and only inert controls", () => {
      const root = render(slug);
      const buttons = [...root.querySelectorAll("button")];
      expect(buttons.length).toBeGreaterThan(0);
      for (const b of buttons) {
        expect(b.getAttribute("type"), b.outerHTML).toBe("button");
        expect(b.getAttribute("aria-disabled"), b.outerHTML).toBe("true");
        expect(b.getAttribute("title"), b.outerHTML).toBe(NOT_BUILT);
      }
      for (const input of root.querySelectorAll("input, textarea")) {
        expect(input.hasAttribute("readonly"), input.outerHTML).toBe(true);
      }
      // Nothing that submits or navigates.
      expect(root.querySelectorAll("form, a[href], select")).toHaveLength(0);
      // The header's action is the screen's only primary button.
      const primary = buttons.filter((b) => b.className.split(/\s+/).includes("bg-primary"));
      expect(primary).toHaveLength(1);
      expect(root.querySelector("header")?.contains(primary[0]!)).toBe(true);
    });

    it("uses only the type tokens, never the display size", () => {
      const html = render(slug).innerHTML;
      expect(html).not.toMatch(/\btext-display\b|\btext-(lg|xl|2xl|3xl|4xl|base)\b/);
    });
  });

  it("meetings carries the consent line", () => {
    expect(render("meetings").textContent).toContain(CONSENT_LINE);
    expect(CONSENT_LINE).toBe("Recording starts only after everyone agrees.");
  });
});
