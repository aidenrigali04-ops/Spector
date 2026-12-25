import { expect, it } from "vitest";
import { upFor } from "./copy-record";

it("says the days a version was up, in the firm's own time zone", () => {
  const up = (from: string, until: string | null, zone = "America/New_York") => upFor({ from, until }, zone);
  expect(up("2026-12-20T15:00:00Z", "2026-12-24T15:00:00Z")).toBe("December 20, 2026 to December 24, 2026");
  expect(up("2026-12-24T15:00:00Z", "2026-12-24T19:00:00Z")).toBe("December 24, 2026");
  expect(up("2026-12-24T15:00:00Z", null)).toBe("Since December 24, 2026");
  // Three in the morning in London is still the day before in Los Angeles.
  expect(up("2026-12-24T03:00:00Z", null, "America/Los_Angeles")).toBe("Since December 23, 2026");
});
