import { describe, expect, it } from "vitest";
import { allocateRefund, CREDIT_REASONS, CREDIT_REASON_LABELS, creditableByLine, creditNoteNumber } from "./corrections";
import { displayStatus } from "./dates";
import { invoiceTotals } from "./totals";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("creditNoteNumber", () => {
  it("counts from its invoice's number, two digits at least", () => {
    expect(creditNoteNumber("HO-2026-0412", 1)).toBe("HO-2026-0412-CN-01");
    expect(creditNoteNumber("HO-2026-0412", 12)).toBe("HO-2026-0412-CN-12");
    expect(creditNoteNumber("HO-2026-0412", 100)).toBe("HO-2026-0412-CN-100");
  });
  it("every reason has a label", () => {
    expect(CREDIT_REASONS.map((r) => CREDIT_REASON_LABELS[r])).toEqual(["Billing error", "Courtesy", "Duplicate", "Other"]);
  });
});

describe("creditableByLine", () => {
  it("is each line's own amount when nothing was taken off the invoice", () => {
    expect(creditableByLine([10000, 25050, 1], 35051)).toEqual([10000, 25050, 1]);
  });
  it("spreads a discount, and always adds up to the total", () => {
    expect(creditableByLine([10000, 30000], 36000)).toEqual([9000, 27000]);
    const lines = [3333, 3333, 3334, 1, 777];
    const { totalCents } = invoiceTotals(lines.map((amountCents) => ({ amountCents })), { kind: "percent", basisPoints: 3333 });
    const each = creditableByLine(lines, totalCents);
    expect(sum(each)).toBe(totalCents);
    each.forEach((c, i) => {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(lines[i]!);
    });
  });
  it("spreads a negative adjustment over the lines that charge something, and credits nothing for it", () => {
    expect(creditableByLine([10000, -2000, 10000], 18000)).toEqual([9000, 0, 9000]);
  });
  it("credits nothing on a line that charged nothing, or an invoice for nothing", () => {
    expect(creditableByLine([0, 5000], 5000)).toEqual([0, 5000]);
    expect(creditableByLine([5000], 0)).toEqual([0]);
    expect(creditableByLine([], 0)).toEqual([]);
  });
  it("stays exact at the largest amounts", () => {
    const each = creditableByLine([9_999_999_998, 1], 9_999_999_997);
    expect(sum(each)).toBe(9_999_999_997);
  });
});

describe("an invoice closed by credit", () => {
  it("reads Credited when nothing was paid on it, and Paid when something was", () => {
    const at = new Date("2026-12-16T19:00:00Z");
    expect(displayStatus({ status: "paid", dueOn: "2026-12-01", amountPaidCents: 0, creditedCents: 5000 }, at, "America/New_York")).toBe("credited");
    expect(displayStatus({ status: "paid", dueOn: "2026-12-01", amountPaidCents: 100, creditedCents: 5000 }, at, "America/New_York")).toBe("paid");
    expect(displayStatus({ status: "paid", dueOn: "2026-12-01", amountPaidCents: 0 }, at, "America/New_York")).toBe("paid");
  });
});

describe("which payments a refund comes from", () => {
  const paid = [
    { id: "new", amountCents: 30000, refundedCents: 10000 },
    { id: "spent", amountCents: 5000, refundedCents: 5000 },
    { id: "old", amountCents: 50000, refundedCents: 0 },
  ];
  it("takes from the newest first, up to what is left of each", () => {
    expect(allocateRefund(paid, 15000)).toEqual([{ paymentId: "new", amountCents: 15000 }]);
    expect(allocateRefund(paid, 45000)).toEqual([
      { paymentId: "new", amountCents: 20000 },
      { paymentId: "old", amountCents: 25000 },
    ]);
    expect(allocateRefund(paid, 70000)).toHaveLength(2);
  });
  it("is null when there isn't enough left to give back, and nothing for nothing", () => {
    expect(allocateRefund(paid, 70001)).toBeNull();
    expect(allocateRefund([], 1)).toBeNull();
    expect(allocateRefund(paid, 0)).toEqual([]);
  });
});
