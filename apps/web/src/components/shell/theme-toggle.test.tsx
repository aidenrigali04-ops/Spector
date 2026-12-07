// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { setTheme, THEME_KEY } from "@/lib/theme";
import { ThemeToggle } from "./theme-toggle";

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = undefined;
  localStorage.clear();
  document.documentElement.className = "";
  vi.unstubAllGlobals();
});

function mount(): HTMLButtonElement {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<ThemeToggle />));
  return host.querySelector("button")!;
}

// jsdom has no matchMedia: stand one in for the device.
const deviceIsDark = (dark: boolean) =>
  vi.stubGlobal("matchMedia", () => ({ matches: dark, addEventListener() {}, removeEventListener() {} }));

describe("ThemeToggle", () => {
  it("offers dark while light shows, and light while dark shows", () => {
    deviceIsDark(false);
    const button = mount();
    expect(button.getAttribute("aria-label")).toBe("Switch to dark theme");
    act(() => setTheme("dark"));
    expect(button.getAttribute("aria-label")).toBe("Switch to light theme");
  });

  it("with system on a dark device, shows the sun and offers light", () => {
    deviceIsDark(true);
    const button = mount();
    expect(button.getAttribute("aria-label")).toBe("Switch to light theme");
    expect(button.querySelector("svg.lucide-sun")).not.toBeNull();
  });

  it("a click flips the class on <html> and the stored value, and back", () => {
    deviceIsDark(false);
    const button = mount();
    expect(button.querySelector("svg.lucide-moon")).not.toBeNull();
    act(() => button.click());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(button.getAttribute("aria-label")).toBe("Switch to light theme");
    act(() => button.click());
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
  });

  it("follows another tab through the storage event", () => {
    deviceIsDark(false);
    const button = mount();
    act(() => {
      localStorage.setItem(THEME_KEY, "dark");
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_KEY, newValue: "dark" }));
    });
    expect(button.getAttribute("aria-label")).toBe("Switch to light theme");
  });

  it("renders on the server without touching the browser", () => {
    const html = renderToString(<ThemeToggle />);
    expect(html).toContain('aria-label="Switch to dark theme"');
    expect(html).toContain('title="Switch to dark theme"');
  });
});
