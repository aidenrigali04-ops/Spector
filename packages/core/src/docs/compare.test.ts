import { describe, expect, it } from "vitest";
import { compareLines } from "./compare";

const changed = (lines: { text: string; changed: boolean }[]) =>
  lines.filter((l) => l.changed).map((l) => l.text);

describe("compareLines", () => {
  it("finds nothing changed in the same text", () => {
    const c = compareLines("One\nTwo", "One\nTwo");
    expect(c.same).toBe(true);
    expect(changed(c.mine)).toEqual([]);
  });

  it("marks a line only one side has, and a line each side wrote differently", () => {
    const c = compareLines(
      "Opening text.\nDana's paragraph.\nClosing.",
      "Opening text.\nSam's paragraph.\nA new line.\nClosing.",
    );
    expect(c.same).toBe(false);
    expect(changed(c.mine)).toEqual(["Dana's paragraph."]);
    expect(changed(c.theirs)).toEqual(["Sam's paragraph.", "A new line."]);
    expect(c.mine.map((l) => l.text)).toEqual(["Opening text.", "Dana's paragraph.", "Closing."]);
  });

  it("matches lines moved around the middle by the longest shared run", () => {
    const c = compareLines("a\nb\nc\nd", "a\nc\nb\nd");
    expect(changed(c.mine).length).toBe(1);
    expect(changed(c.theirs).length).toBe(1);
  });

  it("handles an empty side", () => {
    const c = compareLines("", "Text");
    expect(changed(c.mine)).toEqual([""]);
    expect(changed(c.theirs)).toEqual(["Text"]);
  });

  it("past its size, counts the whole middle as changed but keeps the shared start and end", () => {
    const a = ["start", ...Array.from({ length: 2100 }, (_, i) => `a${i}`), "end"].join("\n");
    const b = ["start", ...Array.from({ length: 2100 }, (_, i) => `b${i}`), "end"].join("\n");
    const c = compareLines(a, b);
    expect(c.mine[0]).toEqual({ text: "start", changed: false });
    expect(c.mine.at(-1)).toEqual({ text: "end", changed: false });
    expect(changed(c.mine).length).toBe(2100);
  });
});
