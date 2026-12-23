/*
 * A year of nights and whose home the children sleep in, for the family law page. 2027 begins on a Friday, which makes
 * the counting plain: night 0 is a Friday, and so is every seventh night after it.
 */

export const YEAR = 2027;
export const NIGHTS = 365;

export type Usual = "weekends" | "mondays" | "wednesdays" | "fives" | "twos" | "turns";
export const USUAL: Record<Usual, { label: string; /** What the parenting plan template asks, and the answer. */ plan: Record<string, string> }> = {
  weekends: { label: "Every other weekend", plan: { week: "main", till: "sun", mid: "no" } },
  mondays: { label: "Every other weekend, to Monday", plan: { week: "main", till: "mon", mid: "no" } },
  wednesdays: { label: "Every other weekend and Wednesdays", plan: { week: "main", till: "sun", mid: "night" } },
  fives: { label: "Half the time, 5-2-2-5", plan: { week: "even" } },
  twos: { label: "Half the time, 2-2-3", plan: { week: "mix" } },
  turns: { label: "Week on, week off", plan: { week: "turns" } },
};
/** Weeks of summer vacation each parent has with the children. */
export const SUMMERS = [0, 2, 3, 4] as const;
export type Summer = (typeof SUMMERS)[number];

/** Whether the children are with the second parent on a night of the usual schedule. */
const RULE: Record<Usual, (night: number) => boolean> = {
  weekends: (n) => second(n) && n % 7 < 2,
  mondays: (n) => second(n) && n % 7 < 3,
  wednesdays: (n) => (second(n) && n % 7 < 2) || n % 7 === 5,
  // Mondays and Tuesdays with one, Wednesdays and Thursdays with the other, and the weekends in turn.
  fives: (n) => n % 7 > 4 || (second(n) && n % 7 < 3),
  // Counted from Monday: two, two, three, then the other way round.
  twos: (n) => {
    const day = (n + 4) % 7;
    return Math.floor((n + 4) / 7) % 2 === 0 ? day === 2 || day === 3 : day !== 2 && day !== 3;
  },
  turns: second,
};
/** Every other week, the first one being the first parent's. */
function second(n: number): boolean {
  return Math.floor(n / 7) % 2 === 1;
}

/** The second parent's weeks start on the first Friday of July, and the first parent's four weeks after that. */
const HIS_SUMMER = 182;
const HER_SUMMER = 210;

/** Every night of the year: true when the children are with the second parent. `handed` are the nights changed by hand. */
export function yearOf(usual: Usual, summer: Summer, handed: ReadonlySet<number> = new Set()): boolean[] {
  return Array.from({ length: NIGHTS }, (_, n) => {
    const his = n >= HIS_SUMMER && n < HIS_SUMMER + summer * 7 ? true : n >= HER_SUMMER && n < HER_SUMMER + summer * 7 ? false : RULE[usual](n);
    return handed.has(n) ? !his : his;
  });
}

const date = (n: number) => new Date(Date.UTC(YEAR, 0, 1 + n));
const words = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
export const nightName = (n: number) => words.format(date(n));

/** Sunday is the innermost of the dome's seven arcs and Saturday the outermost; January is at the left foot. */
export const ringOf = (n: number) => date(n).getUTCDay();
export const weekOf = (n: number) => Math.floor((n + 5) / 7);
export const WEEKS = weekOf(NIGHTS - 1) + 1;

/** The first night of each month. */
export const MONTHS = Array.from({ length: 12 }, (_, m) => {
  const first = new Date(Date.UTC(YEAR, m, 1));
  return { name: new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(first), night: Math.round((first.getTime() - Date.UTC(YEAR, 0, 1)) / 86_400_000) };
});

/*
 * Where the number of nights changes how child support is worked out. Read at each state's own pages in December 2026;
 * New Jersey's and North Carolina's are the versions in force in 2027.
 */
export const LINES: { state: string; nights: number; what: string; source: string; href: string }[] = [
  { state: "Florida", nights: 73, what: "One night in five counts as substantial time, and support is worked out for both homes.", source: "Florida Statutes, 61.30(11)(b)", href: "https://m.flsenate.gov/Statutes/61.30" },
  { state: "New Jersey", nights: 104, what: "Two nights a week, over the year, opens the shared-parenting worksheet.", source: "Court Rules, Appendix IX-B", href: "https://www.njcourts.gov/sites/default/files/attorneys/rules-of-court/app9b.pdf" },
  { state: "North Carolina", nights: 123, what: "When each parent has this many, it’s Worksheet B, for joint custody.", source: "2027 child support worksheets", href: "https://www.ncdhhs.gov/css2643a3/open" },
  { state: "Illinois", nights: 146, what: "When each parent has this many, it’s the shared-care formula.", source: "State guide to income shares", href: "https://hfs.illinois.gov/content/dam/soi/en/web/hfs/sitecollectiondocuments/incomesharesfaq.pdf" },
];
