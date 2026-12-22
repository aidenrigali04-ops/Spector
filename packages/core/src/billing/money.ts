/*
 * Invoice money (M5): whole cents, integers only. No amount is ever a fraction of a cent, and nothing here
 * multiplies money by a floating-point number. Each line rounds once, half away from zero. Browser-safe.
 */

export const LINE_KINDS = ["time", "flat_fee", "expense", "adjustment"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

/** The largest amount an invoice or a line can hold: $99,999,999.99. */
export const MAX_CENTS = 9_999_999_999;

/** A whole number divided by a positive whole number, rounded half away from zero. */
export function divideRounded(numerator: number, divisor: number): number {
  const sign = numerator < 0 ? -1 : 1;
  const n = Math.abs(numerator);
  const whole = Math.floor(n / divisor);
  const rest = n - whole * divisor;
  const rounded = rest * 2 >= divisor ? whole + 1 : whole;
  return rounded === 0 ? 0 : sign * rounded;
}

/** Cents as dollars: "$1,980.00"; a negative amount takes a minus sign in front, "−$45.00". */
export function formatMoney(cents: number): string {
  const n = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(n / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const text = `$${dollars}.${(n % 100).toString().padStart(2, "0")}`;
  return cents < 0 ? `−${text}` : text;
}

/**
 * What a person typed as an amount, in cents: "1980", "$1,980.5", "1,980.50", "-45" or "−$45.00". Null for
 * anything else: letters, a third decimal, commas in the wrong places, or more than the largest amount.
 */
export function parseMoney(input: string): number | null {
  const m = /^([-−])?\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/^([-−])\s+/, "$1"));
  if (!m) return null;
  const whole = m[2]!.replace(/,/g, "");
  if (whole.length > 8) return null;
  const cents = Number(whole) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  if (cents > MAX_CENTS) return null;
  return m[1] && cents !== 0 ? -cents : cents;
}

/** Minutes as billed: rounded up to the firm's increment (6 minutes is a tenth of an hour). */
export function billableMinutes(minutes: number, incrementMinutes: number): number {
  if (minutes <= 0) return 0;
  const step = Math.max(1, Math.trunc(incrementMinutes));
  return Math.ceil(Math.trunc(minutes) / step) * step;
}

/** Billed minutes as hours for display: 12 minutes is "0.2", 90 is "1.5", 100 is "1.67". */
export function formatHours(minutes: number): string {
  const hundredths = divideRounded(minutes * 100, 60);
  const text = `${Math.floor(hundredths / 100)}.${(hundredths % 100).toString().padStart(2, "0")}`;
  return text.replace(/(\.\d)0$/, "$1");
}

export interface LineAmountInput {
  kind: LineKind;
  /** Time lines: the minutes worked, before rounding up to the increment. */
  minutes?: number | null;
  /** Other lines: how many, a whole number (1 when left out). */
  quantity?: number | null;
  /** Time lines: cents an hour. Other lines: cents each; an adjustment may be negative. */
  rateCents: number;
}

/**
 * A line's amount in cents. A time line is its billed minutes at its hourly rate, rounded once; any other line
 * is its quantity times its price. `private.line_amount_cents` in the database does the same, and both are
 * checked against money-cases.json.
 */
export function lineAmountCents(line: LineAmountInput, incrementMinutes: number): number {
  if (line.kind === "time") return divideRounded(billableMinutes(line.minutes ?? 0, incrementMinutes) * line.rateCents, 60);
  return (line.quantity ?? 1) * line.rateCents;
}
