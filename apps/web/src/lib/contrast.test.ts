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
    expect(contrastRatio("#ffffff", "#616a74")).toBeCloseTo(
      contrastRatio("#616a74", "#ffffff"),
      10,
    );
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

const css = readFileSync(
  fileURLToPath(new URL("../app/(paper)/globals.css", import.meta.url)),
  "utf8",
);
const tokens = parseDesignTokens(css);

/** Text pairs: [text token, background token]. WCAG 2.2 AA body text needs 4.5:1. */
const TEXT_PAIRS: [string, string][] = [
  ["ink", "paper"],
  ["ink", "desk"],
  ["ink-2", "paper"],
  ["muted", "paper"],
  ["muted", "surface"],
  ["muted", "desk"],
  ["cta-fg", "cta"],
  ["cta-fg", "cta-hover"],
  ["cta-ink", "paper"],
  ["cta-ink", "cta-soft"],
  ["danger", "paper"],
  ["danger", "danger-soft"],
  ["ok", "paper"],
  ["ok", "ok-soft"],
  ["warn", "warn-soft"],
];

const STATUSES = ["verified", "review", "problem", "unchecked"] as const;
for (const s of STATUSES) {
  TEXT_PAIRS.push(
    [`color-status-${s}-fg`, `color-status-${s}-bg`],
    [`color-status-${s}-fg`, "paper"],
  );
}

/** Non-text pairs (WCAG 1.4.11): the focus ring and the calendar's event marks need 3:1. */
const UI_PAIRS: [string, string][] = [
  ["cta", "paper"],
  ["cta", "desk"],
  ...["court", "deadline", "consultation"].map((k): [string, string] => [
    `color-event-${k}`,
    "paper",
  ]),
];

describe("design tokens", () => {
  it("are found in globals.css, the citation statuses included", () => {
    for (const name of [
      "ink",
      "paper",
      "muted",
      "cta",
      ...STATUSES.flatMap((s) => [
        `color-status-${s}`,
        `color-status-${s}-bg`,
        `color-status-${s}-fg`,
      ]),
    ]) {
      expect(tokens, name).toHaveProperty(name);
    }
  });

  it("keep the locked status colours (owner, 2026-12-06)", () => {
    expect(tokens["color-status-verified-fg"]).toBe("#00722e");
    expect(tokens["color-status-review-fg"]).toBe("#8a5300");
    expect(tokens["color-status-problem-fg"]).toBe("#b80010");
    expect(tokens["color-status-unchecked-fg"]).toBe("#4f5862");
  });

  it.each(TEXT_PAIRS)("%s on %s is at least 4.5:1", (fg, bg) => {
    expect(contrastRatio(tokens[fg]!, tokens[bg]!)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(UI_PAIRS)("%s against %s is at least 3:1", (fg, bg) => {
    expect(contrastRatio(tokens[fg]!, tokens[bg]!)).toBeGreaterThanOrEqual(3);
  });
});
