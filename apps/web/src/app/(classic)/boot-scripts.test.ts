import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("boot scripts", () => {
  it("are rendered by the root layout only: React never renders a script tag on a client navigation", () => {
    const offenders = sources(SRC)
      .filter((file) => /<script\b/.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC, file).split(sep).join("/"));
    expect(offenders).toEqual(["app/(classic)/layout.tsx"]);
  });

  it("include the sidebar's saved width, with the theme and the folded sections", () => {
    const layout = readFileSync(join(SRC, "app/(classic)/layout.tsx"), "utf8");
    for (const name of ["THEME_BOOT_SCRIPT", "NAV_FOLD_BOOT_SCRIPT", "SIDEBAR_BOOT_SCRIPT"]) {
      expect(layout, name).toContain(`__html: ${name}`);
    }
  });
});
