import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseDesignTokens } from "./contrast";

describe("contrastRatio", () => {
  it("is 21 for black on white and 1 for a colour on itself", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#1b63e0", "#1b63e0")).toBeCloseTo(1, 5);
  });

  it("does not depend on the order of the colours", () => {
    expect(contrastRatio("#ffffff", "#616a74")).toBeCloseTo(contrastRatio("#616a74", "#ffffff"), 10);
  });

  it("accepts three-digit hex and any case", () => {
    expect(contrastRatio("#FFF", "#000")).toBeCloseTo(21, 5);
  });

  it("matches a known WCAG value", () => {
    // #767676 on white is the classic 4.54:1 grey.
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it("rejects anything that is not a hex colour", () => {
    expect(() => contrastRatio("blue", "#fff")).toThrow();
    expect(() => contrastRatio("#12345", "#fff")).toThrow();
  });
});

const css = readFileSync(fileURLToPath(new URL("../app/(classic)/classic.css", import.meta.url)), "utf8");
const tokens = parseDesignTokens(css);

/** Text pairs: [text token, background token]. WCAG 2.2 AA body text needs 4.5:1. */
const TEXT_PAIRS: [string, string][] = [
  ["foreground", "background"],
  ["card-foreground", "card"],
  ["popover-foreground", "popover"],
  ["muted-foreground", "background"],
  ["muted-foreground", "muted"],
  ["muted-foreground", "card"],
  ["secondary-foreground", "secondary"],
  ["accent-foreground", "accent"],
  ["primary-foreground", "primary"],
  ["primary-foreground", "primary-hover"],
  ["primary", "background"],
  ["destructive-foreground", "destructive"],
  ["destructive", "background"],
  ["success", "background"],
  // Real pairs in the components: a destructive menu item, resting and highlighted; links and
  // muted text on a hovered row; the tooltip's inverted colours.
  ["destructive", "popover"],
  ["destructive-subtle-foreground", "destructive-subtle"],
  ["primary", "accent"],
  ["muted-foreground", "accent"],
  ["background", "foreground"],
];

const STATUSES = ["verified", "review", "problem", "unchecked"] as const;
for (const s of STATUSES) {
  TEXT_PAIRS.push([`status-${s}-fg`, `status-${s}-bg`], [`status-${s}-fg`, "background"], [`status-${s}-fg`, "card"]);
}

/** Non-text pairs (WCAG 1.4.11): focus ring and the edge of a text field need 3:1. */
const UI_PAIRS: [string, string][] = [
  ["ring", "background"],
  ["ring", "card"],
  ["input", "background"],
  ["input", "card"],
  // Calendar event types: legend icons and the bar on each event.
  ...["court", "deadline", "meeting", "consultation"].flatMap((k): [string, string][] => [
    [`event-${k}`, "card"],
    [`event-${k}`, "background"],
  ]),
];

describe("design tokens", () => {
  it("are found in globals.css, every one with a light and a dark value", () => {
    expect(Object.keys(tokens.light).length).toBeGreaterThan(30);
    expect(Object.keys(tokens.dark).sort()).toEqual(Object.keys(tokens.light).sort());
  });

  it("include the shadcn names and Spector's status tokens", () => {
    const required = [
      "background", "foreground", "primary", "primary-foreground", "muted", "muted-foreground", "border",
      "input", "ring", "card", "card-foreground", "popover", "popover-foreground", "destructive",
      "destructive-foreground", "secondary", "secondary-foreground", "accent", "accent-foreground",
      ...STATUSES.flatMap((s) => [`status-${s}`, `status-${s}-bg`, `status-${s}-fg`]),
    ];
    for (const name of required) expect(tokens.light, name).toHaveProperty(name);
  });

  it("keep the owner's starting values in light mode", () => {
    expect(tokens.light.background).toBe("#fbfdfe");
    expect(tokens.light.foreground).toBe("#0c121a");
    expect(tokens.light.border).toBe("#dce0e4");
    expect(tokens.light.muted).toBe("#f1f4f7");
    expect(tokens.light["muted-foreground"]).toBe("#616a74");
  });

  it("have a light-theme fallback for browsers without light-dark(), matching the light values", () => {
    const start = css.indexOf("@fallback:start");
    const end = css.indexOf("@fallback:end");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, end);
    expect(block).toContain("@supports not (color: light-dark(white, black))");
    const fallback = Object.fromEntries(
      [...block.matchAll(/--([a-z0-9-]+)\s*:\s*(#[0-9a-f]+)\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]),
    );
    expect(fallback).toEqual(tokens.light);
  });

  it("use a primary blue tuned away from the reference site's #166fe5", () => {
    expect(tokens.light.primary).not.toBe("#166fe5");
  });

  for (const mode of ["light", "dark"] as const) {
    describe(`${mode} mode`, () => {
      it.each(TEXT_PAIRS)("%s on %s is at least 4.5:1", (fg, bg) => {
        expect(contrastRatio(tokens[mode][fg], tokens[mode][bg])).toBeGreaterThanOrEqual(4.5);
      });

      it.each(UI_PAIRS)("%s against %s is at least 3:1", (fg, bg) => {
        expect(contrastRatio(tokens[mode][fg], tokens[mode][bg])).toBeGreaterThanOrEqual(3);
      });
    });
  }
});
