import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");
// The public site's own components: they sit outside the app shell, on pages where the document does scroll.
const SITE = join("components", "site") + "/";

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
      .map((f) => f.slice(SRC.length + 1))
      .filter((f) => !f.startsWith(SITE));
    expect(offenders).toEqual([]);
  });

  it("the public site's components, which may scroll the page, stay out of the app shell", () => {
    const users = sources(SRC)
      .filter((f) => /components\/site\/(?:hero|demo)/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(SRC.length + 1))
      .filter((f) => !f.startsWith(SITE) && !f.startsWith("app/(paper)/(site)/"));
    expect(users).toEqual([]);
  });

  it("the shell is a fixed frame, and the document under it is locked", () => {
    const shell = readFileSync(join(SRC, "components/shell/shell.tsx"), "utf8");
    expect(shell).toMatch(/data-app-frame className="fixed inset-0 [^"]*overflow-clip/);
    const css = readFileSync(join(SRC, "app/(paper)/globals.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toContain(
      'html:has(> body > [data-app-frame]:not([style*="display: none"])), body:has(> [data-app-frame]:not([style*="display: none"])) { height: 100%; overflow: hidden; overscroll-behavior: none; }',
    );
  });
});
