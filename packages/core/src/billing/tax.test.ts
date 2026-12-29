import { describe, expect, it } from "vitest";
import { creditableByLine } from "./corrections";
import { formatTaxRate, parseTaxRate, taxLabel } from "./tax";
import { invoiceTotals } from "./totals";

describe("a tax rate", () => {
  it("is read as people type one, to four decimals", () => {
    expect(["7.625", "7.625%", " 8 % ", "4.712", ".5", "0.0001", "30"].map(parseTaxRate)).toEqual([76_250, 76_250, 80_000, 47_120, 5_000, 1, 300_000]);
    expect(["", "%", ".", "0", "0.00%", "30.0001", "7.62501", "-5", "7,5", "eight", "100"].map(parseTaxRate)).toEqual(Array(11).fill(null));
  });

  it("is written without the zeros it doesn't need", () => {
    expect([76_250, 80_000, 47_120, 5_000, 1, 300_000].map(formatTaxRate)).toEqual(["7.625%", "8%", "4.712%", "0.5%", "0.0001%", "30%"]);
    expect(taxLabel("New Mexico gross receipts tax", 76_250)).toBe("New Mexico gross receipts tax (7.625%)");
    expect(taxLabel(null, null)).toBe("Tax");
  });
});

describe("tax on an invoice", () => {
  it("is on the taxed lines, less their share of the discount, rounded once", () => {
    const lines = [{ amountCents: 100_000 }, { amountCents: 50_000, taxed: false }];
    expect(invoiceTotals(lines, null, 76_250)).toEqual({ subtotalCents: 150_000, discountCents: 0, taxableCents: 100_000, taxCents: 7_625, totalCents: 157_625 });
    // $150.00 off is $100.00 off what is taxed.
    expect(invoiceTotals(lines, { kind: "amount", cents: 15_000 }, 76_250)).toMatchObject({ taxableCents: 90_000, taxCents: 6_863, totalCents: 141_863 });
    expect(invoiceTotals(lines, { kind: "percent", basisPoints: 10_000 }, 76_250)).toMatchObject({ taxableCents: 0, taxCents: 0, totalCents: 0 });
    expect(invoiceTotals([{ amountCents: 50_000, taxed: false }], null, 76_250)).toMatchObject({ taxableCents: 0, taxCents: 0, totalCents: 50_000 });
  });

  it("holds the largest invoice to the cent", () => {
    expect(invoiceTotals([{ amountCents: 9_999_999_999 }], { kind: "amount", cents: 1 }, 299_999)).toMatchObject({ taxableCents: 9_999_999_998, taxCents: 2_999_989_999 });
  });
});

describe("what a line can give back", () => {
  it("is its share of the total with its tax, and together they are the invoice's total", () => {
    const amounts = [100_000, 50_000, 33_333];
    const taxed = [true, false, true];
    const { totalCents, taxCents } = invoiceTotals(amounts.map((amountCents, i) => ({ amountCents, taxed: taxed[i] })), { kind: "percent", basisPoints: 1_000 }, 76_250);
    const shares = creditableByLine(amounts, totalCents, { taxCents, taxed });
    expect(shares.reduce((a, b) => a + b, 0)).toBe(totalCents);
    expect(shares[1]).toBe(45_000);
    expect(shares[0]).toBe(90_000 + 6_862);
  });
});
