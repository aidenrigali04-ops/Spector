import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/(paper)/(app)/settings/access/actions", () => ({ accessAction: async () => ({ ok: true }) }));
const { untilWords } = await import("./access-ui");

describe("the last day somebody has access", () => {
  it("is a share's own, which ends with that day's last second", () => {
    expect(untilWords("2027-02-05T04:59:59.000Z", "America/New_York")).toBe("Until Feb 4, 2027");
  });
  it("is the day before a cover's end, which is midnight after it", () => {
    expect(untilWords("2027-02-05T05:00:00.000Z", "America/New_York")).toBe("Until Feb 4, 2027");
  });
  it("is said to be open-ended when nobody set one", () => {
    expect(untilWords(null, "America/New_York")).toBe("Until ended");
  });
});
