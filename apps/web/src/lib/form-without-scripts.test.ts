import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

/*
 * A form can be sent before its page's scripts have loaded: the server then runs the action and draws the page with what
 * came back. With an action bound while the page is drawn (`action.bind(null, id)` inside the component), React can't
 * match the two, and the page is never finished. What an action needs goes in the form, as a hidden field, or is bound
 * once by the server component that draws the form.
 */
describe("forms sent before their page's scripts load", () => {
  it("no component that keeps an action's answer binds an action as it's drawn", () => {
    const offenders = sources(SRC)
      .filter((f) => {
        const source = readFileSync(f, "utf8");
        return /\buseActionState\b/.test(source) && /\.bind\(\s*null\b/.test(source);
      })
      .map((f) => f.slice(SRC.length + 1));
    expect(offenders).toEqual([]);
  });
});
