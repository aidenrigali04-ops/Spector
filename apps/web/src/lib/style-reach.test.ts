import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..");

function files(dir: string, kind: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p, kind);
    return kind.test(name) && !/\.test\./.test(name) ? [p] : [];
  });
}

/** Where the block opened at `open` ends. */
function blockEnd(css: string, open: number): number {
  for (let i = open, depth = 0; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return i + 1;
  }
  return css.length;
}

/** A stylesheet's selectors on a screen, without its comments and what's only for paper. */
function selectors(css: string): string[] {
  let text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (let at = text.indexOf("@media print"); at >= 0; at = text.indexOf("@media print")) text = text.slice(0, at) + text.slice(blockEnd(text, text.indexOf("{", at)));
  return [...text.matchAll(/([^{};]+)\{/g)].flatMap((m) => (m[1]!.includes("@") ? [] : split(m[1]!, /,/)));
}

/** A selector cut at `at`, except inside brackets. */
function split(selector: string, at: RegExp): string[] {
  const parts = [""];
  let depth = 0;
  for (const c of selector.trim()) {
    if (c === "(" || c === "[") depth++;
    if (c === ")" || c === "]") depth--;
    if (depth === 0 && at.test(c)) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** The page's own frame, or anything at all. */
const FRAME = /^(?:html|:root|body|main|\*)(?![\w-])|^:has\(/;

/** `html:has(x) body`: the frame is asked what it holds, on behalf of something inside it. */
const reachesIn = (selector: string) =>
  split(selector, /[\s>+~]/)
    .slice(0, -1)
    .some((step) => FRAME.test(step) && step.includes(":has("));

/*
 * A browser marks an element whose descendants depend on what it holds. With `html` marked, every element added or taken
 * away anywhere asks which descendants that could change, and one Tailwind `group-has-*` class in the sheet (the
 * documents list has one) answers "any of them", so the whole page is styled again. On the landing page that was 1,336
 * elements at each step of its demo, and in Docs every element on the screen. Ask the element itself: `body:has(x)`.
 */
describe("a page's frame isn't asked what it holds on behalf of something inside it", () => {
  it("knows the shape", () => {
    expect(reachesIn("html:has([data-app-frame]) body")).toBe(true);
    expect(reachesIn(":root:has(.x) > main")).toBe(true);
    expect(reachesIn("body:has([data-app-frame])")).toBe(false);
    expect(reachesIn("main:has(> .site-body)")).toBe(false);
    expect(reachesIn(".file:has(li :checked) .file-paper")).toBe(false);
  });

  it("no stylesheet does", () => {
    const wrong = files(SRC, /\.css$/).flatMap((f) =>
      selectors(readFileSync(f, "utf8"))
        .filter(reachesIn)
        .map((s) => `${f.slice(SRC.length + 1)}: ${s}`),
    );
    expect(wrong).toEqual([]);
  });

  it("no class name does", () => {
    const wrong = files(SRC, /\.tsx?$/).filter((f) => /\[(?:html|:root|body|main)[^\]"'`\s]*:has\(/.test(readFileSync(f, "utf8")));
    expect(wrong.map((f) => f.slice(SRC.length + 1))).toEqual([]);
  });
});
