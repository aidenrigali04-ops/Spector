// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, parseTheme, THEME_BOOT_SCRIPT, THEME_KEY } from "./theme";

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
