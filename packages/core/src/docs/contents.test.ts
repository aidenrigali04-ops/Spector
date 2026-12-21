import { describe, expect, it } from "vitest";
import { contentsStyleOf, pageAt } from "./contents";

describe("the table of contents", () => {
  it("reads a stored style, page numbers when it's not one it knows", () => {
    expect(contentsStyleOf("links")).toBe("links");
    expect(contentsStyleOf("page_numbers")).toBe("page_numbers");
    expect(contentsStyleOf("dots")).toBe("page_numbers");
    expect(contentsStyleOf(undefined)).toBe("page_numbers");
  });

  it("finds a position's page from where the pages start", () => {
    const starts = [0, 120, 340, 340, 800];
    expect(pageAt(starts, 0)).toBe(1);
    expect(pageAt(starts, 119)).toBe(1);
    expect(pageAt(starts, 120)).toBe(2);
    expect(pageAt(starts, 339)).toBe(2);
    // A page all footnote starts where the next one does: the text is on the later one.
    expect(pageAt(starts, 340)).toBe(4);
    expect(pageAt(starts, 5000)).toBe(5);
    expect(pageAt([], 50)).toBe(1);
  });
});
