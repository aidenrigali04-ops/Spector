import { describe, expect, it } from "vitest";
import { channelName, recordChannelName } from "./names";

describe("channelName", () => {
  it("lower-cases, folds accents and hyphenates", () => {
    expect(channelName("Smith v. Jones (NY)")).toBe("smith-v-jones-ny");
    expect(channelName("José Álvarez")).toBe("jose-alvarez");
    expect(channelName("  trial_team  ")).toBe("trial_team");
    expect(channelName("Bellhaven Marine Supply Inc.")).toBe("bellhaven-marine-supply-inc");
  });

  it("is null when nothing is left, and never over 80 characters or ending in a hyphen", () => {
    expect(channelName("!!!")).toBeNull();
    const long = channelName(`${"a".repeat(79)} b`)!;
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith("-")).toBe(false);
  });
});

describe("recordChannelName", () => {
  it("adds the matter number when the name is taken, then a counter", () => {
    expect(recordChannelName("Vendor NDA", "1001.014", new Set())).toBe("vendor-nda");
    expect(recordChannelName("Vendor NDA", "1001.014", new Set(["vendor-nda"]))).toBe("vendor-nda-1001-014");
    expect(recordChannelName("Vendor NDA", "1001.014", new Set(["vendor-nda", "vendor-nda-1001-014"]))).toBe("vendor-nda-2");
    expect(recordChannelName("Vendor NDA", null, new Set(["vendor-nda"]))).toBe("vendor-nda-2");
  });
});
