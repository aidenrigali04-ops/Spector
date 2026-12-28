// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DropdownMenu } from "radix-ui";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { THEME_KEY } from "@/lib/theme";
import { DARK_THEME_LABEL, LIGHT_THEME_LABEL, ThemeMenuItem } from "./theme-menu-item";
import { SettingsForm } from "./settings-form";

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // A light device.
  window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never;
});

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  localStorage.clear();
  document.documentElement.className = "";
});

function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
}

const item = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[role=menuitem]")).find((e) =>
    [DARK_THEME_LABEL, LIGHT_THEME_LABEL].includes(e.textContent ?? ""),
  )!;

describe("the account menu's theme switch", () => {
  it("flips to dark and back, saving each choice on <html> and in storage", () => {
    render(
      <DropdownMenu.Root open>
        <DropdownMenu.Content>
          <ThemeMenuItem />
        </DropdownMenu.Content>
      </DropdownMenu.Root>,
    );
    expect(item().textContent).toBe(DARK_THEME_LABEL);
    act(() => item().click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(item().textContent).toBe(LIGHT_THEME_LABEL);
    act(() => item().click());
    expect(document.documentElement.classList.contains("light")).toBe(true);
    // Light is the default (owner, 2026-12-25), so choosing it clears the stored value.
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });
});

describe("Settings, Theme", () => {
  it("offers System, Light and Dark, Light by default, and a choice made in the menu shows here", () => {
    render(<SettingsForm />);
    const set = Array.from(document.querySelectorAll("fieldset")).find((f) => f.querySelector("legend")?.textContent === "Theme")!;
    const radios = Array.from(set.querySelectorAll<HTMLElement>("[role=radio]"));
    expect(radios.map((r) => r.textContent?.split(/(?=[A-Z])/)[0])).toEqual(["System", "Light", "Dark"]);
    expect(radios[1]!.getAttribute("aria-checked")).toBe("true");
    act(() => radios[2]!.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(radios[2]!.getAttribute("aria-checked")).toBe("true");
    act(() => radios[0]!.click());
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
    expect(radios[0]!.getAttribute("aria-checked")).toBe("true");
    act(() => radios[1]!.click());
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
