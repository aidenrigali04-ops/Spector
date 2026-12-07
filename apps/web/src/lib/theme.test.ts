// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  effectiveTheme,
  parseTheme,
  readTheme,
  setTheme,
  subscribeTheme,
  THEME_BOOT_SCRIPT,
  THEME_KEY,
} from "./theme";

afterEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

describe("parseTheme", () => {
  it("reads the three choices and takes anything else as system", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("")).toBe("system");
    expect(parseTheme("Dark")).toBe("system");
    expect(parseTheme("blue")).toBe("system");
  });
});

describe("applyTheme", () => {
  it("puts light or dark on the root, one at a time, and leaves other classes alone", () => {
    const root = document.documentElement;
    root.className = "h-full antialiased";
    applyTheme("dark", root);
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
    applyTheme("light", root);
    expect(root.classList.contains("light")).toBe(true);
    expect(root.classList.contains("dark")).toBe(false);
    applyTheme("system", root);
    expect(root.classList.contains("light") || root.classList.contains("dark")).toBe(false);
    expect(root.className).toBe("h-full antialiased");
  });
});

describe("THEME_BOOT_SCRIPT", () => {
  const run = () => new Function(THEME_BOOT_SCRIPT)();

  it("adds the stored class before first paint", () => {
    localStorage.setItem(THEME_KEY, "light");
    run();
    expect(document.documentElement.classList.contains("light")).toBe(true);
    localStorage.setItem(THEME_KEY, "dark");
    document.documentElement.className = "";
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("adds nothing for system, a bad value or nothing stored", () => {
    run();
    localStorage.setItem(THEME_KEY, "system");
    run();
    localStorage.setItem(THEME_KEY, "purple");
    run();
    expect(document.documentElement.className).toBe("");
  });

  it("does not throw when storage is blocked", () => {
    const get = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      expect(run).not.toThrow();
    } finally {
      Object.defineProperty(window, "localStorage", get);
    }
  });
});

describe("the shared store", () => {
  it("sets, reads and clears: system removes the stored value and both classes", () => {
    expect(readTheme()).toBe("system");
    setTheme("dark");
    expect(readTheme()).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setTheme("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("light")).toBe(true);
    setTheme("system");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.className).toBe("");
    expect(readTheme()).toBe("system");
  });

  it("reads an unknown stored value as system", () => {
    localStorage.setItem(THEME_KEY, "blue");
    expect(readTheme()).toBe("system");
  });

  it("tells subscribers in this tab, and stops after unsubscribe", () => {
    const seen = vi.fn();
    const off = subscribeTheme(seen);
    setTheme("dark");
    expect(seen).toHaveBeenCalledTimes(1);
    off();
    setTheme("light");
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("follows a change from another tab: the storage event re-applies it and notifies", () => {
    const seen = vi.fn();
    const off = subscribeTheme(seen);
    localStorage.setItem(THEME_KEY, "dark");
    window.dispatchEvent(new StorageEvent("storage", { key: THEME_KEY, newValue: "dark" }));
    expect(seen).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    window.dispatchEvent(new StorageEvent("storage", { key: "spector:other", newValue: "x" }));
    expect(seen).toHaveBeenCalledTimes(1);
    off();
  });

  it("resolves system with the device and leaves a chosen theme alone", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(effectiveTheme("system")).toBe("dark");
    expect(effectiveTheme("light")).toBe("light");
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    expect(effectiveTheme("system")).toBe("light");
    expect(effectiveTheme("dark")).toBe("dark");
    vi.unstubAllGlobals();
  });
});
