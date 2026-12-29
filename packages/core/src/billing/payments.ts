/*
 * Payments (M5, Slice 3a): Stripe's test cards, business days for bank transfers, and how methods and statuses
 * read. Browser-safe: no provider is named here; the simulated processor lives on the server.
 */

/** Stripe's test cards and what each does. Nothing else is accepted while payments are in Test mode. */
export const TEST_CARDS = {
  "4242424242424242": "succeeds",
  "4000000000000002": "declined",
  "4000000000003220": "authenticate",
  // Pays; a refund to it fails later, as Stripe's does.
  "4000000000005126": "succeeds",
  // Pays, and the client's bank disputes it straight away.
  "4000000000000259": "succeeds",
} as const;

/** The last four of the test card whose refunds fail. */
export const REFUND_FAILS_LAST4 = "5126";

export type TestCardOutcome = (typeof TEST_CARDS)[keyof typeof TEST_CARDS] | "not_a_test_card";

const digitsOf = (number: string) => number.replace(/[\s-]/g, "");

/** The Luhn check every card number passes. */
export function luhnValid(number: string): boolean {
  const d = digitsOf(number);
  if (!/^\d{12,19}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

/** What a typed card number does in Test mode: one of Stripe's outcomes, or refused. */
export function testCardOutcome(number: string): TestCardOutcome {
  const d = digitsOf(number);
  if (!luhnValid(d)) return "not_a_test_card";
  return (TEST_CARDS as Record<string, TestCardOutcome>)[d] ?? "not_a_test_card";
}

/** The last four digits: all a payment keeps of a card. */
export function cardLast4(number: string): string {
  return digitsOf(number).slice(-4);
}

/** The day `n` business days after `day` (YYYY-MM-DD), counting only Mondays to Fridays: Saturday + 1 is Monday. */
export function addBusinessDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  const weekend = () => d.getUTCDay() === 0 || d.getUTCDay() === 6;
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (!weekend()) left -= 1;
  }
  return d.toISOString().slice(0, 10);
}

export const PAYMENT_METHODS = ["card", "bank_transfer", "check", "wire", "cash", "trust_transfer"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** The methods someone at the firm records by hand; card and bank transfer come through the pay page. */
export const RECORDED_METHODS = ["check", "wire", "cash", "trust_transfer"] as const satisfies readonly PaymentMethod[];

const METHOD_LABELS: Record<PaymentMethod, string> = {
  card: "Card",
  bank_transfer: "Bank transfer",
  check: "Check",
  wire: "Wire",
  cash: "Cash",
  trust_transfer: "Transfer from trust",
};
export const paymentMethodLabel = (m: PaymentMethod) => METHOD_LABELS[m];

export const PAYMENT_STATUSES = ["requires_payment_method", "requires_action", "processing", "succeeded", "failed"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  requires_payment_method: "Incomplete",
  requires_action: "Needs authentication",
  processing: "Processing",
  succeeded: "Succeeded",
  failed: "Failed",
};

/** Where money lands: operating for earned fees, trust for money held for the client. */
export type PaymentDestination = "operating" | "trust";
export const DESTINATION_LABELS: Record<PaymentDestination, string> = { operating: "Operating account", trust: "Trust account" };
