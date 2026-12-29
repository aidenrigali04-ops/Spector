import { describe, expect, it } from "vitest";
import { FEE_TERMS } from "../crm/pipeline";
import { lastDayOfLastMonth, runBillsTime, runStep } from "./runs";

describe("a billing run", () => {
  it("bills up to the end of last month", () => {
    expect(lastDayOfLastMonth("2026-12-28")).toBe("2026-11-30");
    expect(lastDayOfLastMonth("2027-01-01")).toBe("2026-12-31");
    expect(lastDayOfLastMonth("2028-03-31")).toBe("2028-02-29");
  });

  it("bills time only where it is billed by the hour", () => {
    expect(FEE_TERMS.filter((t) => runBillsTime(t.value)).map((t) => t.value)).toEqual(["hourly", "retainer"]);
    expect(runBillsTime(null)).toBe(true);
  });

  it("says what each invoice waits for", () => {
    const draft = { status: "draft", asked: false } as const;
    expect(runStep({ ...draft, approval: "not_required" })).toBe("review");
    expect(runStep({ ...draft, approval: "waiting" })).toBe("review");
    expect(runStep({ ...draft, approval: "waiting", asked: true })).toBe("asked");
    expect(runStep({ ...draft, approval: "approved", asked: true })).toBe("ready");
    expect(runStep({ status: "open", approval: "approved", asked: true })).toBe("open");
    expect(runStep({ status: "paid", approval: "approved", asked: true })).toBe("paid");
    expect(runStep({ status: "void", approval: "waiting", asked: false })).toBe("closed");
    expect(runStep({ status: "uncollectible", approval: "waiting", asked: false })).toBe("closed");
  });
});
