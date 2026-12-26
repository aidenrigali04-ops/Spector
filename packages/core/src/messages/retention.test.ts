import { describe, expect, it } from "vitest";
import { daysText, RETENTION_DAYS, RETENTION_SCOPES, retentionScope } from "./retention";

describe("how long messages are kept", () => {
  it("puts every kind of conversation under one of four limits", () => {
    expect(["client", "matter", "general", "open", "private", "dm", "group_dm"].map((k) => retentionScope(k as Parameters<typeof retentionScope>[0]))).toEqual([
      "records",
      "records",
      "public",
      "public",
      "private",
      "direct",
      "direct",
    ]);
    expect(RETENTION_SCOPES.map((s) => s.scope)).toEqual(["records", "public", "private", "direct"]);
  });

  it("says a limit in years when it is some", () => {
    expect(RETENTION_DAYS.map(daysText)).toEqual(["30 days", "90 days", "180 days", "1 year", "2 years", "3 years", "5 years", "7 years", "10 years"]);
    expect(daysText(1)).toBe("1 day");
    expect(daysText(400)).toBe("400 days");
  });
});
