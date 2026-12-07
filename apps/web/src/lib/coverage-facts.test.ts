import { describe, expect, it } from "vitest";
import { coverageFacts } from "./coverage-facts";

describe("coverageFacts", () => {
  it("reads the limits, the retention days and fixture mode from the environment", () => {
    expect(coverageFacts({})).toEqual({ max: 150, cap: 50, days: 30, fixture: false });
    expect(
      coverageFacts({
        SPECTOR_MAX_CITATIONS_PER_RUN: "40",
        SPECTOR_DAILY_RUN_CAP: "7",
        SPECTOR_RETENTION_DAYS: "90",
        SPECTOR_FIXTURE_MODE: "true",
        NODE_ENV: "development",
      }),
    ).toEqual({ max: 40, cap: 7, days: 90, fixture: true });
  });
});
