import { describe, expect, it } from "vitest";
import { channelName, matterChannel } from "./channel-name";

describe("a matter's channel", () => {
  it("is named the way the product names it", () => {
    expect(channelName("Smith v. Jones (NY)")).toBe("smith-v-jones-ny");
    expect(channelName("José Álvarez")).toBe("jose-alvarez");
    expect(channelName("  trial_team  ")).toBe("trial_team");
    expect(channelName("!!!")).toBeNull();
  });

  it("adds the matter number when two matters share a name", () => {
    expect(matterChannel("Vendor NDA", "1001.014", new Set())).toBe("vendor-nda");
    expect(matterChannel("Vendor NDA", "1001.014", new Set(["vendor-nda"]))).toBe("vendor-nda-1001-014");
  });
});
