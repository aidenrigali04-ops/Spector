// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { FOLD_ATTR, FOLD_KEY, NAV_FOLD_BOOT_SCRIPT, parseFolded } from "./nav-fold";

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute(FOLD_ATTR);
});

const run = () => new Function(NAV_FOLD_BOOT_SCRIPT)();
const marked = () => [...new Set(document.documentElement.getAttribute(FOLD_ATTR)?.split(" ").filter(Boolean))].sort();

describe("parseFolded", () => {
  it("reads the saved ids, and 'none' as nothing folded", () => {
    expect([...parseFolded("tools,recent")].sort()).toEqual(["recent", "tools"]);
    expect([...parseFolded("none")]).toEqual([]);
    expect([...parseFolded("firm")]).toEqual(["firm"]);
  });

  it("takes a missing, empty or malformed value as the default (Firm folded)", () => {
    for (const bad of [null, "", "garbage", "tools,bogus", "tools,,recent", "none,tools", "Tools", " tools"]) {
      expect([...parseFolded(bad)]).toEqual(["firm"]);
    }
  });
});

describe("NAV_FOLD_BOOT_SCRIPT", () => {
  it("marks the document with the stored folded sections, Firm open when it is not stored", () => {
    localStorage.setItem(FOLD_KEY, "tools,recent");
    run();
    expect(marked()).toEqual(["recent", "tools"]);
  });

  it("marks nothing folded for 'none'", () => {
    localStorage.setItem(FOLD_KEY, "none");
    run();
    expect(marked()).toEqual(["none"]);
  });

  it("applies the default for nothing stored, an empty value or a malformed one", () => {
    run();
    expect(marked()).toEqual(["firm"]);
    for (const bad of ["", "garbage", "tools,bogus", "tools,,recent", "none,tools", "{}"]) {
      document.documentElement.removeAttribute(FOLD_ATTR);
      localStorage.setItem(FOLD_KEY, bad);
      run();
      expect(marked()).toEqual(["firm"]);
    }
  });

  it("agrees with parseFolded", () => {
    for (const raw of ["tools", "firm,recent", "recent,tools,firm", "none", "", "x", "firm,firm"]) {
      localStorage.setItem(FOLD_KEY, raw);
      document.documentElement.removeAttribute(FOLD_ATTR);
      run();
      const expected = [...parseFolded(raw)].sort();
      expect(marked()).toEqual(expected.length ? expected : ["none"]);
    }
  });

  it("has no template interpolation and no data in it", () => {
    expect(NAV_FOLD_BOOT_SCRIPT).not.toContain("${");
    expect(NAV_FOLD_BOOT_SCRIPT).not.toContain("`");
  });

  it("does not throw when storage is blocked, and marks the default", () => {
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
    expect(marked()).toEqual(["firm"]);
  });
});
