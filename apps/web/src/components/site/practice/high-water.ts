/*
 * What one client has agreed to before, as marks on a tide staff: the cap on its liability in each contract it has
 * signed, in months of fees. The client is the sample firm's Tidewater Robotics; its customers and their contracts are
 * made up.
 */

export interface Signed {
  who: string;
  months: number;
  year: number;
  section: string;
  words: string;
}

/** The top of the staff. */
export const TOP = 36;

export const SIGNED: readonly Signed[] = [
  { who: "Brightline Freight", months: 6, year: 2023, section: "9.1", words: "Neither party’s total liability will be more than the fees paid in the six months before the claim." },
  { who: "Larch Shipyard", months: 9, year: 2024, section: "12", words: "Tidewater’s liability is limited to nine months of fees." },
  { who: "Ferrous Marine", months: 12, year: 2024, section: "10.3", words: "The customer may recover no more than it paid in the twelve months before the claim arose." },
  { who: "Pike Instruments", months: 18, year: 2025, section: "11.2", words: "Each party’s liability is capped at eighteen months of fees." },
  { who: "Hollis Subsea", months: 24, year: 2026, section: "14.1", words: "Tidewater’s liability will not exceed the fees paid or payable over twenty-four months." },
];

export const HIGHEST = SIGNED.reduce((a, b) => (b.months > a.months ? b : a));
const LOWEST = SIGNED.reduce((a, b) => (b.months < a.months ? b : a));

const NUMBER = ["no", "one", "two", "three", "four", "five", "six", "seven"];
export const sayMonths = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

export interface Precedent {
  /** Whether they've ever gone this high. */
  gone: boolean;
  say: string;
  /** The contract that says it: the closest one that goes at least this high, or the highest there is. */
  from: Signed;
}

export function precedent(months: number): Precedent {
  const as = SIGNED.filter((s) => s.months >= months);
  const from = as.reduce((a, b) => (b.months < a.months ? b : a), HIGHEST);
  if (!as.length) return { gone: false, from, say: `No. That’s ${sayMonths(months - HIGHEST.months)} more than they’ve ever agreed to. The most was ${sayMonths(HIGHEST.months)}, for ${HIGHEST.who}.` };
  if (as.length === SIGNED.length) return { gone: true, from, say: `Yes, every time. The lowest cap they’ve signed is ${sayMonths(LOWEST.months)}, for ${LOWEST.who}.` };
  if (as.length === 1)
    return { gone: true, from, say: from.months === months ? `Once, for ${from.who}. It’s the most they’ve ever agreed to.` : `Once. ${from.who} got ${sayMonths(from.months)}, the most they’ve ever agreed to.` };
  const times = `Yes, in ${NUMBER[as.length]} of ${NUMBER[SIGNED.length]} contracts.`;
  return { gone: true, from, say: `${times} ${from.months === months ? `${from.who} got exactly this.` : `The closest is ${from.who}, at ${sayMonths(from.months)}.`}` };
}
