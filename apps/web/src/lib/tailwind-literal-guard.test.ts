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

/*
 * Tailwind makes CSS only for the class names it finds written out in the source. A variant joined on at run time
 * (`${wide}grid`, with wide = "@min-[760px]/record:") gives the element the right class and no rule for it: the page
 * looks right in a test and wrong in a browser.
 */
describe("Tailwind classes are written out whole", () => {
  it("no class name is built by joining a variant or prefix onto a utility", () => {
    // A variant ends in ":", so the utility after it starts at once: `${wide}grid`, not an id's `${id}-heading`.
    const joined = /\$\{[A-Za-z_$][\w$.]*\}(?:@|\[|[a-z])/;
    const offenders = sources(SRC)
      .flatMap((f) =>
        readFileSync(f, "utf8")
          .split("\n")
          .map((line, i) => ({ line, at: `${f.slice(SRC.length + 1)}:${i + 1}` }))
          .filter(({ line }) => /class|clsx|\bcn\(/.test(line) && joined.test(line)),
      )
      .map(({ at }) => at);
    expect(offenders).toEqual([]);
  });
});
