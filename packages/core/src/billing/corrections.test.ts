import { describe, expect, it } from "vitest";
import { allocateRefund, allocateReturn, CREDIT_REASONS, CREDIT_REASON_LABELS, creditableByLine, creditNoteNumber } from "./corrections";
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

describe("allocateReturn", () => {
  const paid = [
    { id: "card", amountCents: 40000, refundedCents: 10000, keepable: true },
    { id: "trust", amountCents: 20000, refundedCents: 0, keepable: false },
    { id: "check", amountCents: 50000, refundedCents: 0, keptCents: 5000, keepable: true },
  ];

  it("refunds the payments, newest first, and gives the client's credit back only after them", () => {
    expect(allocateReturn(paid, 7000, 35000, "refund")).toEqual({ refunds: [{ paymentId: "card", amountCents: 30000 }, { paymentId: "trust", amountCents: 5000 }], keeps: [], creditBackCents: 0 });
    // 30,000 + 20,000 + 45,000 can go back, and then the credit.
    expect(allocateReturn(paid, 7000, 100000, "refund")).toMatchObject({ creditBackCents: 5000 });
    expect(allocateReturn(paid, 7000, 102000, "refund")).toMatchObject({ creditBackCents: 7000 });
    expect(allocateReturn(paid, 7000, 102001, "refund")).toBeNull();
  });

  it("keeping gives credit back first, holds operating money, and refunds trust money only for what is left", () => {
    expect(allocateReturn(paid, 7000, 7000, "keep")).toEqual({ refunds: [], keeps: [], creditBackCents: 7000 });
    expect(allocateReturn(paid, 7000, 60000, "keep")).toEqual({
      refunds: [],
      keeps: [{ paymentId: "card", amountCents: 30000 }, { paymentId: "check", amountCents: 23000 }],
      creditBackCents: 7000,
    });
    expect(allocateReturn(paid, 0, 80000, "keep")).toEqual({
      refunds: [{ paymentId: "trust", amountCents: 5000 }],
      keeps: [{ paymentId: "card", amountCents: 30000 }, { paymentId: "check", amountCents: 45000 }],
      creditBackCents: 0,
    });
    // A newer payment from trust stays where it is while an older check can be kept.
    expect(allocateReturn([paid[1]!, paid[2]!], 0, 20000, "keep")).toEqual({ refunds: [], keeps: [{ paymentId: "check", amountCents: 20000 }], creditBackCents: 0 });
    expect(allocateReturn(paid, 0, 95001, "keep")).toBeNull();
    expect(allocateReturn(paid, 0, 0, "keep")).toEqual({ refunds: [], keeps: [], creditBackCents: 0 });
  });
});

describe("an invoice the client's credit paid", () => {
  it("is paid, not credited, whatever else was credited on it", () => {
    const at = new Date("2026-12-28T12:00:00Z");
    expect(displayStatus({ status: "paid", dueOn: "2026-12-31", amountPaidCents: 0, creditedCents: 500, clientCreditCents: 500 }, at, "UTC")).toBe("paid");
    expect(displayStatus({ status: "paid", dueOn: "2026-12-31", amountPaidCents: 0, creditedCents: 500, clientCreditCents: 0 }, at, "UTC")).toBe("credited");
  });
});
