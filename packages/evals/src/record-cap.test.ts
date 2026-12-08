import { describe, expect, it } from "vitest";
import { DEFAULT_RECORD_CAP, recordCap } from "./record-cap";

describe("record:cl --max", () => {
  it("takes a whole number from 1 to 50", () => {
    expect(recordCap("1")).toBe(1);
    expect(recordCap("50")).toBe(50);
  });

  it("falls back to the default cap for anything else, never to no cap", () => {
    for (const odd of [undefined, "", "abc", "NaN", "Infinity", "-1", "0", "51", "2.5", "1e3"]) {
      expect(recordCap(odd)).toBe(DEFAULT_RECORD_CAP);
    }
  });
});
