import { describe, expect, it } from "vitest";
import { changedBillingSettings, checkBillingSettings, nextInvoiceNumber, tidyBillingSettings, type BillingSettings } from "./billing-settings";

const settings = (over: Partial<BillingSettings> = {}): BillingSettings => ({
  numberPrefix: "ML",
  startingNumber: 137,
  defaultTerms: "net_30",
  memo: "",
  footer: "",
  paymentInstructions: "",
  trustPaymentInstructions: "",
  timeIncrementMinutes: 6,
  approvalRequired: true,
  remindersOn: false,
  reminderOffsets: [-3, 7],
  taxId: "",
  ...over,
});

describe("the firm's invoicing settings", () => {
  it("says what is wrong with each, and nothing when they can be saved", () => {
    expect(checkBillingSettings(settings())).toEqual({});
    expect(checkBillingSettings(settings({ taxId: "12-3456789", timeIncrementMinutes: 30, defaultTerms: "on_receipt" }))).toEqual({});
    expect(Object.keys(checkBillingSettings(settings({ numberPrefix: "TOO LONG", startingNumber: 0, defaultTerms: "net_7", timeIncrementMinutes: 10, taxId: "12", memo: "x".repeat(2001) }))).sort()).toEqual([
      "defaultTerms",
      "memo",
      "numberPrefix",
      "startingNumber",
      "taxId",
      "timeIncrementMinutes",
    ]);
  });

  it("asks for a day only while reminders are on", () => {
    expect(checkBillingSettings(settings({ remindersOn: true, reminderOffsets: [] })).reminderOffsets).toContain("at least one day");
    expect(checkBillingSettings(settings({ remindersOn: false, reminderOffsets: [] }))).toEqual({});
  });

  it("tidies what was typed, so only real changes count", () => {
    const typed = tidyBillingSettings(settings({ numberPrefix: " ml ", memo: "Thank you.  ", taxId: "123456789", reminderOffsets: [7, -3, 7] }));
    expect(typed).toMatchObject({ numberPrefix: "ML", memo: "Thank you.", taxId: "12-3456789", reminderOffsets: [-3, 7] });
    expect(changedBillingSettings(typed, settings())).toEqual(["memo", "taxId"]);
  });

  it("the next number follows the first one only until an invoice has taken it", () => {
    expect(nextInvoiceNumber(settings({ numberPrefix: "ho", startingNumber: 73 }), { year: 2026, sequence: 1, taken: false })).toBe("HO-2026-0073");
    expect(nextInvoiceNumber(settings({ startingNumber: 73 }), { year: 2026, sequence: 151, taken: true })).toBe("ML-2026-0151");
  });
});
