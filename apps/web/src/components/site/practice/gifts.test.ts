import { describe, expect, it } from "vitest";
import { along, inFront, THINGS } from "./gifts";

describe("the line of tags", () => {
  it("goes the short way round", () => {
    expect(along(0, 1)).toBe(1);
    expect(along(0, 8)).toBe(-1);
    expect(along(-1, 7)).toBe(-2);
    expect(along(4, 0)).toBe(0);
    expect(along(8, 0)).toBe(9);
  });
  it("knows what's in front however far it has gone", () => {
    expect([0, 1, 9, -1, -9, -10].map((n) => inFront(n))).toEqual([0, 1, 0, 8, 0, 8]);
    for (let at = -20; at <= 20; at++) for (let to = 0; to < THINGS.length; to++) expect(inFront(along(at, to))).toBe(to);
  });
});
