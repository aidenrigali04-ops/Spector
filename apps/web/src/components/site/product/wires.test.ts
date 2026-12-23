import { describe, expect, it } from "vitest";
import { COLLEAGUES, KNOT, LINES, LONGEST_WORDS, offLine, pose, whoHasIt, whoIsOn } from "./wires";

const start = (d: string) => d.slice(1, d.indexOf("C")).split(" ").map(Number);
const finish = (d: string) => d.split(" ").slice(-2).map(Number);

describe("the strings", () => {
  it("reach the knot for whoever is on the line, and never for anyone else", () => {
    for (const who of COLLEAGUES) {
      expect(start(pose(who, 1).string)).toEqual([...KNOT]);
      const [x, y] = start(pose(who, 0).string) as [number, number];
      expect(Math.hypot(x - KNOT[0], y - KNOT[1]), who).toBeGreaterThan(90);
    }
    expect(finish(pose("you").string)).toEqual([...KNOT]);
  });

  it("stay on the knot when the spring pulls past it", () => {
    for (const who of COLLEAGUES) expect(start(pose(who, 1.08).string)).toEqual([...KNOT]);
  });

  it("run left to right, so the words on them are never upside down", () => {
    for (const who of COLLEAGUES) {
      const { string } = pose(who, 1);
      expect(finish(string)[0]!, who).toBeGreaterThan(start(string)[0]!);
    }
    expect(finish(pose("you").string)[0]!).toBeGreaterThan(start(pose("you").string)[0]!);
  });
});

describe("the words beside them", () => {
  it("say who is on each line and who can't tell", () => {
    expect(LINES.map(whoIsOn)).toEqual([
      "Dana, Priya and Lee are on this line. Theo isn’t, and can’t tell there is one.",
      "Priya and Theo are on this line. Dana and Lee aren’t, and can’t tell there is one.",
      "Everyone at your firm is on this line from the day they join.",
    ]);
    expect(LINES.map(whoHasIt)).toEqual([
      "Dana, Priya and Lee have it. Theo doesn’t know there’s a line.",
      "Priya and Theo have it. Dana and Lee don’t know there’s a line.",
      "Everyone at your firm has it.",
    ]);
  });

  it("leave nobody out, and fit in a bubble", () => {
    for (const line of LINES) {
      expect([...line.on, ...offLine(line)].sort()).toEqual([...COLLEAGUES].sort());
      for (const words of line.says) expect(words.length).toBeLessThanOrEqual(LONGEST_WORDS);
    }
  });
});
