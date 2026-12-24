import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error -- the copy Next reads `source` with, which comes without types.
import { pathToRegexp } from "next/dist/compiled/path-to-regexp";
import { describe, expect, it } from "vitest";
import { PICTURE_HEADERS } from "./picture-headers";

const covers = (path: string) => PICTURE_HEADERS.some((h) => pathToRegexp(h.source).test(path));
const APP = join(__dirname, "../app");

/** The first part of every page's and route's address. */
function firstParts(dir = APP): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name.startsWith("(") ? firstParts(join(dir, e.name)) : [e.name]) : []));
}

describe("how long a browser keeps the site's pictures", () => {
  it("covers the site's pictures and the logos, in folders too", () => {
    for (const path of ["/site/sky-1280.avif", "/site/scenes/pricing-960.avif", "/brand/spector-logo-badge.png"]) {
      expect(existsSync(join(__dirname, "../../public", path)), path).toBe(true);
      expect(covers(path), path).toBe(true);
    }
  });

  it("leaves out the help center's, which have to match the words beside them", () => {
    expect(covers("/site/help/set-up-my-firm-1.avif")).toBe(false);
  });

  it("never covers a page: nothing in the app answers under those folders", () => {
    expect(firstParts()).not.toContain("site");
    expect(firstParts()).not.toContain("brand");
    for (const path of ["/", "/try/docs", "/help/open-a-matter", "/lawyers/jo-park"]) expect(covers(path), path).toBe(false);
  });
});
