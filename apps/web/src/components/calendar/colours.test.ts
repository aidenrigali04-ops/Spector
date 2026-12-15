import { CALENDAR_COLORS } from "@spector/core";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { compile } from "tailwindcss";
import { expect, it } from "vitest";
import { calendarColor } from "./kinds";

/*
 * Tailwind leaves out a theme colour whose name it finds nowhere in the source, and calendarColor builds its names as
 * it runs. Left out of the light theme, an all-day deadline is white on white: there, and not to be seen.
 */
it("ships every calendar's colour in the light theme", async () => {
  const paper = join(process.cwd(), "src/app/(paper)");
  const { build } = await compile(readFileSync(join(paper, "globals.css"), "utf8"), {
    base: paper,
    loadStylesheet: async (id, base) => {
      const path = createRequire(join(paper, "x.js")).resolve(id === "tailwindcss" ? "tailwindcss/index.css" : id);
      return { path, base: dirname(path) || base, content: readFileSync(path, "utf8") };
    },
  });
  // Nothing in the source names them, so nothing is passed as found.
  const light = build([]).match(/:root, :host \{[^}]*\}/)![0];
  for (const color of CALENDAR_COLORS) {
    const name = /var\((.+)\)/.exec(String((calendarColor(color) as Record<string, string>)["--cal"]))![1];
    expect(light, name).toMatch(new RegExp(`${name}: #[0-9a-f]{6};`));
  }
});
