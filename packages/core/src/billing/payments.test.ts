import { describe, expect, it } from "vitest";
import { addBusinessDays, cardLast4, luhnValid, PAYMENT_METHODS, paymentMethodLabel, testCardOutcome } from "./payments";

describe("test cards", () => {
  it("are Stripe's own: one succeeds, one is declined, one asks for authentication", () => {
    expect(testCardOutcome("4242 4242 4242 4242")).toBe("succeeds");
    expect(testCardOutcome("4000000000000002")).toBe("declined");
    expect(testCardOutcome("4000-0000-0000-3220")).toBe("authenticate");
  });

  it("refuses any other number, a real one included, before it reaches the processor", () => {
    expect(testCardOutcome("4111 1111 1111 1111")).toBe("not_a_test_card");
    expect(testCardOutcome("4242 4242 4242 4241")).toBe("not_a_test_card");
    expect(testCardOutcome("")).toBe("not_a_test_card");
    expect(testCardOutcome("4242 4242 4242 4242 4")).toBe("not_a_test_card");
  });

  it("checks the Luhn digit", () => {
    expect(luhnValid("4242424242424242")).toBe(true);
    expect(luhnValid("4242424242424241")).toBe(false);
    expect(luhnValid("abc")).toBe(false);
  });

  it("keep only the last four", () => {
    expect(cardLast4("4242 4242 4242 4242")).toBe("4242");
    expect(cardLast4("4000-0000-0000-3220")).toBe("3220");
  });
});

describe("addBusinessDays", () => {
  it("skips Saturdays and Sundays", () => {
    // Wednesday 2026-12-16 + 3 business days is Monday the 21st.
    expect(addBusinessDays("2026-12-16", 3)).toBe("2026-12-21");
    // Friday + 1 is Monday; Saturday + 1 is Monday too.
    expect(addBusinessDays("2026-12-18", 1)).toBe("2026-12-21");
    expect(addBusinessDays("2026-12-19", 1)).toBe("2026-12-21");
    expect(addBusinessDays("2026-12-21", 0)).toBe("2026-12-21");
  });

  it("crosses a month and a year", () => {
    expect(addBusinessDays("2026-12-30", 3)).toBe("2027-01-04");
  });
});

describe("payment methods", () => {
  it("are named as a lawyer reads them", () => {
    expect(PAYMENT_METHODS).toEqual(["card", "bank_transfer", "check", "wire", "cash", "trust_transfer"]);
    expect(paymentMethodLabel("trust_transfer")).toBe("Transfer from trust");
    expect(paymentMethodLabel("bank_transfer")).toBe("Bank transfer");
  });
});
