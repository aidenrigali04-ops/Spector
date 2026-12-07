import { describe, expect, it } from "vitest";
import { coverageFacts } from "./coverage-facts";

describe("coverageFacts", () => {
  it("reads the limits, the retention days and fixture mode from the environment", () => {
    expect(coverageFacts({})).toEqual({ max: 150, cap: 50, days: 30, fixture: false, history: true, membersKept: false });
    expect(
      coverageFacts({
        SPECTOR_MAX_CITATIONS_PER_RUN: "40",
        SPECTOR_DAILY_RUN_CAP: "7",
        SPECTOR_RETENTION_DAYS: "90",
        SPECTOR_FIXTURE_MODE: "true",
        NODE_ENV: "development",
      }),
    ).toEqual({ max: 40, cap: 7, days: 90, fixture: true, history: true, membersKept: false });
  });

  it("says there is no History where no check store can exist (Vercel, a production deployment)", () => {
    expect(coverageFacts({ VERCEL: "1" }).history).toBe(false);
    expect(coverageFacts({ NODE_ENV: "production", VERCEL_ENV: "production" }).history).toBe(false);
  });

  it("says members' check records are kept with the hosted database, and not without it or with an unusable URL", () => {
    const HOSTED = "postgresql://user:password@db.invalid:6543/postgres";
    expect(coverageFacts({ VERCEL: "1", SPECTOR_DATABASE_URL: HOSTED })).toMatchObject({ history: false, membersKept: true });
    expect(coverageFacts({ VERCEL: "1" }).membersKept).toBe(false);
    expect(coverageFacts({ VERCEL: "1", SPECTOR_DATABASE_URL: "https://example.com" }).membersKept).toBe(false);
  });
});
