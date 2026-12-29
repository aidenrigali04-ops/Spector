import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { billableMinutes, divideRounded, formatHours, formatMoney, lineAmountCents, MAX_CENTS, parseMoney, type LineAmountInput } from "./money";
import { invoiceTotals, type Discount } from "./totals";

interface MoneyCase {
  name: string;
  lines: LineAmountInput[];
  discount: Discount | null;
  increment: number;
  /** A tax rate, and the lines it isn't on. */
  taxPpm?: number;
  untaxed?: number[];
  expected: { lineAmounts: number[]; subtotalCents: number; discountCents: number; taxableCents?: number; taxCents: number; totalCents: number };
}
// The same table the database's test reads: if the two ways of adding up ever part, one of them fails.
const CASES = JSON.parse(readFileSync(fileURLToPath(new URL("./money-cases.json", import.meta.url)), "utf8")) as MoneyCase[];

describe("invoice money", () => {
  it("lineAmountCents and invoiceTotals match every row of money-cases.json", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
    for (const c of CASES) {
      const amounts = c.lines.map((l) => lineAmountCents(l, c.increment));
      expect(amounts, c.name).toEqual(c.expected.lineAmounts);
      const totals = invoiceTotals(amounts.map((amountCents, i) => ({ amountCents, taxed: !c.untaxed?.includes(i) })), c.discount, c.taxPpm);
      expect(totals, c.name).toEqual({
        subtotalCents: c.expected.subtotalCents,
        discountCents: c.expected.discountCents,
        taxableCents: c.expected.taxableCents ?? 0,
        taxCents: c.expected.taxCents,
        totalCents: c.expected.totalCents,
      });
      // The total is always the lines shown, less the discount shown, and the tax.
      expect(totals.totalCents, c.name).toBe(amounts.reduce((a, b) => a + b, 0) - totals.discountCents + totals.taxCents);
      for (const n of [...amounts, ...Object.values(totals)]) expect(Number.isSafeInteger(n), c.name).toBe(true);
    }
  });

  it("0.1 hour at $333.33 is $33.33, and 7 minutes bill as 0.2 hours by default", () => {
    expect(lineAmountCents({ kind: "time", minutes: 6, rateCents: 33_333 }, 6)).toBe(3_333);
    expect(billableMinutes(7, 6)).toBe(12);
    expect(formatHours(billableMinutes(7, 6))).toBe("0.2");
    expect(lineAmountCents({ kind: "time", minutes: 7, rateCents: 65_000 }, 6)).toBe(13_000);
    expect(billableMinutes(0, 6)).toBe(0);
    expect(billableMinutes(-5, 6)).toBe(0);
    expect(formatHours(90)).toBe("1.5");
    expect(formatHours(100)).toBe("1.67");
    expect(formatHours(60)).toBe("1.0");
  });

  it("rounds half away from zero, on both sides of it", () => {
    expect(divideRounded(5, 10)).toBe(1);
    expect(divideRounded(4, 10)).toBe(0);
    expect(divideRounded(-5, 10)).toBe(-1);
    expect(divideRounded(-4, 10)).toBe(0);
    expect(Object.is(divideRounded(-4, 10), 0)).toBe(true);
    expect(divideRounded(15, 10)).toBe(2);
    expect(divideRounded(25, 10)).toBe(3);
  });

  it("a one-third discount rounds once, and the total equals the rounded lines less the rounded discount", () => {
    const lines = [3_333, 3_333, 3_333].map((amountCents) => ({ amountCents }));
    expect(invoiceTotals(lines, { kind: "percent", basisPoints: 3_333 })).toEqual({ subtotalCents: 9_999, discountCents: 3_333, taxableCents: 0, taxCents: 0, totalCents: 6_666 });
    expect(invoiceTotals([{ amountCents: 10_000 }], { kind: "percent", basisPoints: 3_333 }).discountCents).toBe(3_333);
  });

  it("a 100% discount gives $0.00, and $99,999,999.99 survives every step", () => {
    expect(invoiceTotals([{ amountCents: 134_500 }], { kind: "percent", basisPoints: 10_000 }).totalCents).toBe(0);
    expect(lineAmountCents({ kind: "flat_fee", quantity: 1, rateCents: MAX_CENTS }, 6)).toBe(MAX_CENTS);
    expect(invoiceTotals([{ amountCents: MAX_CENTS }], { kind: "percent", basisPoints: 10_000 })).toEqual({
      subtotalCents: MAX_CENTS,
      discountCents: MAX_CENTS,
      taxableCents: 0,
      taxCents: 0,
      totalCents: 0,
    });
    expect(formatMoney(MAX_CENTS)).toBe("$99,999,999.99");
    expect(parseMoney("$99,999,999.99")).toBe(MAX_CENTS);
    expect(parseMoney("100,000,000.00")).toBeNull();
  });

  it("formatMoney and parseMoney round-trip every amount; parseMoney refuses 19.805 and 12a", () => {
    for (const cents of [0, 1, 9, 10, 99, 100, 101, 198_000, 198_050, 100_000_000, MAX_CENTS, -1, -4_500, -198_050]) {
      expect(parseMoney(formatMoney(cents)), String(cents)).toBe(cents);
    }
    expect(formatMoney(198_000)).toBe("$1,980.00");
    expect(formatMoney(-4_500)).toBe("−$45.00");
    expect(formatMoney(5)).toBe("$0.05");
    expect(parseMoney("1980")).toBe(198_000);
    expect(parseMoney("$1,980.5")).toBe(198_050);
    expect(parseMoney("1,980.50")).toBe(198_050);
    expect(parseMoney(" 1980.5 ")).toBe(198_050);
    expect(parseMoney("-45")).toBe(-4_500);
    expect(Object.is(parseMoney("-0"), 0)).toBe(true);
    for (const bad of ["19.805", "12a", "", " ", "$", "1,98", "19,80.50", "1.2.3", "1e3", "$-5", "--5", ".5", "5.", "١٢"]) {
      expect(parseMoney(bad), bad).toBeNull();
    }
  });
});
