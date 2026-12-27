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
  it("reads the three choices and takes anything else as light, the default", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("system")).toBe("system");
    expect(parseTheme(null)).toBe("light");
    expect(parseTheme("")).toBe("light");
    expect(parseTheme("Dark")).toBe("light");
    expect(parseTheme("blue")).toBe("light");
  });
});

describe("applyTheme", () => {
  it("puts the choice on the root, one class at a time, and leaves other classes alone", () => {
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
    expect(root.className).toBe("h-full antialiased system");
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

  it("adds light for a bad value or nothing stored, and system only when it was chosen", () => {
    run();
    expect(document.documentElement.className).toBe("light");
    localStorage.setItem(THEME_KEY, "purple");
    document.documentElement.className = "";
    run();
    expect(document.documentElement.className).toBe("light");
    localStorage.setItem(THEME_KEY, "system");
    document.documentElement.className = "";
    run();
    expect(document.documentElement.className).toBe("system");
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
      expect(document.documentElement.classList.contains("light")).toBe(true);
    } finally {
      Object.defineProperty(window, "localStorage", get);
    }
  });
});

describe("the shared store", () => {
  it("sets, reads and clears: light, the default, removes the stored value", () => {
    expect(readTheme()).toBe("light");
    setTheme("dark");
    expect(readTheme()).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setTheme("system");
    expect(localStorage.getItem(THEME_KEY)).toBe("system");
    expect(document.documentElement.className).toBe("system");
    expect(readTheme()).toBe("system");
    setTheme("light");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.className).toBe("light");
    expect(readTheme()).toBe("light");
  });

  it("reads an unknown stored value as light", () => {
    localStorage.setItem(THEME_KEY, "blue");
    expect(readTheme()).toBe("light");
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
