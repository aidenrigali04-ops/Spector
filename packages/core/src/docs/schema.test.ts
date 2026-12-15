import { describe, expect, it } from "vitest";
import { DOC_SCHEMA } from "./schema";

describe("the document schema this build knows", () => {
  it("is a whole number, 1 or more: a save without one is from a build before it", () => {
    expect(Number.isInteger(DOC_SCHEMA)).toBe(true);
    expect(DOC_SCHEMA).toBeGreaterThanOrEqual(1);
  });
});
