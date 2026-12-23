/*
 * One building's leases, read for three questions. Every answer carries the sentence it came from and its page, the way a
 * review table keeps them. The building, its tenants and their leases are made up.
 */

export type Ask = "left" | "rise" | "notice";

export interface Cell {
  /** Windows lit: years, percent a year or months. Null when there's no limit at all. */
  n: number | null;
  says: string;
  page: number;
  words: string;
}
export interface Lease {
  floor: string;
  tenant: string;
  cells: Record<Ask, Cell>;
}

/** Windows on a floor. A lease longer than this, or a rise with no limit, lights them all. */
export const WINDOWS = 12;

export const ASKS: Record<Ask, { ask: string; window: string; found: string; rows: number[] }> = {
  left: {
    ask: "How long is left?",
    window: "Each lit window is a year left on the lease.",
    found: "Tully Print and Northlight Yoga are both out within the year.",
    rows: [2, 5],
  },
  rise: {
    ask: "How much can the rent rise?",
    window: "Each lit window is one percent the rent can go up in a year.",
    found: "Two leases have no limit at all, and one of them has ten years to run.",
    rows: [3, 6],
  },
  notice: {
    ask: "How early must they say they’re staying?",
    window: "Each lit window is a month of notice before the lease ends.",
    found: "Pine State Dental must say so a year ahead. Northlight Yoga can leave it to the last three months.",
    rows: [0, 5],
  },
};

/** From the top floor down, each lease as it stands in January 2027. */
export const LEASES: readonly Lease[] = [
  {
    floor: "6",
    tenant: "Pine State Dental",
    cells: {
      left: { n: 4, says: "Ends December 31, 2030", page: 2, words: "The term ends at midnight on December 31, 2030." },
      rise: { n: 3, says: "3% a year", page: 4, words: "On each January 1, the base rent goes up by three percent." },
      notice: { n: 12, says: "12 months before", page: 17, words: "The tenant may renew only by written notice given at least twelve months before the term ends." },
    },
  },
  {
    floor: "5",
    tenant: "Ledger & Oak",
    cells: {
      left: { n: 7, says: "Ends February 28, 2034", page: 1, words: "This lease runs for ten years, through February 28, 2034." },
      rise: { n: 5, says: "Inflation, up to 5% a year", page: 5, words: "The rent rises each year with the Consumer Price Index, but never by more than five percent." },
      notice: { n: 9, says: "9 months before", page: 21, words: "To renew, the tenant gives notice no later than nine months before the last day of the term." },
    },
  },
  {
    floor: "4",
    tenant: "Tully Print",
    cells: {
      left: { n: 1, says: "Ends November 30, 2027", page: 2, words: "The lease ends on November 30, 2027, unless it is renewed." },
      rise: { n: 2, says: "2% a year", page: 3, words: "Rent for each lease year is the last year’s rent plus two percent." },
      notice: { n: 6, says: "6 months before", page: 9, words: "A tenant that means to stay says so in writing six months before the end." },
    },
  },
  {
    floor: "3",
    tenant: "Larkspur Studio",
    cells: {
      left: { n: 5, says: "Ends January 31, 2032", page: 1, words: "The term is seven years and ends on January 31, 2032." },
      rise: { n: null, says: "No limit", page: 6, words: "Each year the landlord may set the rent at what it believes the market will bear." },
      notice: { n: 6, says: "6 months before", page: 14, words: "The option to renew lapses if notice is not received six months before the term ends." },
    },
  },
  {
    floor: "2",
    tenant: "Alba Physical Therapy",
    cells: {
      left: { n: 3, says: "Ends March 31, 2030", page: 2, words: "The last day of the term is March 31, 2030." },
      rise: { n: 3, says: "3% a year", page: 4, words: "Base rent increases three percent on each anniversary." },
      notice: { n: 8, says: "8 months before", page: 12, words: "Notice to renew must reach the landlord eight months before the last day of the term." },
    },
  },
  {
    floor: "1",
    tenant: "Northlight Yoga",
    cells: {
      left: { n: 1, says: "Ends August 31, 2027", page: 1, words: "This lease ends on August 31, 2027." },
      rise: { n: 4, says: "4% a year", page: 3, words: "The monthly rent goes up four percent every September 1." },
      notice: { n: 3, says: "3 months before", page: 7, words: "The tenant may stay another two years by telling the landlord three months ahead." },
    },
  },
  {
    floor: "Street",
    tenant: "Tern Bakery",
    cells: {
      left: { n: 10, says: "Ends January 31, 2037", page: 2, words: "The term is ten years, through January 31, 2037." },
      rise: { n: null, says: "No limit", page: 5, words: "The landlord may raise the rent each January 1 by an amount it chooses." },
      notice: { n: 9, says: "9 months before", page: 19, words: "The tenant may renew once, for five years, on nine months’ written notice." },
    },
  },
];
export const lit = (c: Cell) => Math.min(WINDOWS, c.n ?? WINDOWS);
