import { describe, expect, it } from "vitest";
import { lately } from "./known";

describe("lately", () => {
  it("knows a thing for as long as it keeps coming, and a while after", () => {
    let now = 0;
    const known = lately(15_000, () => now);
    expect(known.meet("a")).toBe(true);
    // The newest message of a quiet firm is in every read: it isn't sent again after fifteen seconds.
    for (now = 700; now < 60_000; now += 700) {
      expect(known.meet("a")).toBe(false);
      known.forget();
    }
    now += 15_001;
    known.forget();
    expect(known.has("a")).toBe(false);
    expect(known.meet("a")).toBe(true);
  });
});
