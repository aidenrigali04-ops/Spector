import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

describe("the page under the app shell never scrolls", () => {
  it("no component scrolls the page: scrollIntoView and window scrolling are not used (use scrollWithin)", () => {
    const offenders = sources(SRC)
      .filter((f) => !f.endsWith(join("lib", "scroll-within.ts")))
      .filter((f) =>
        /\.scrollIntoView\(|window\.scroll(?:To|By)?\(|document\.(?:body|documentElement)\.scroll/.test(readFileSync(f, "utf8")),
      )
      .map((f) => f.slice(SRC.length + 1));
    expect(offenders).toEqual([]);
  });

  it("the shell is a fixed frame, and the document under it is locked", () => {
    const shell = readFileSync(join(SRC, "components/shell/shell.tsx"), "utf8");
    expect(shell).toMatch(/data-app-frame className="fixed inset-0 [^"]*overflow-clip/);
    const css = readFileSync(join(SRC, "app/(paper)/globals.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain(
      "html:has([data-app-frame]), html:has([data-app-frame]) body { height: 100%; overflow: hidden; overscroll-behavior: none; }",
    );
  });
});
