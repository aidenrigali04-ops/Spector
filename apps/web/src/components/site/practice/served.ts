import { addDays, daysBetween, isHoliday, weekday } from "../../try/dates";

/*
 * The first 90 days of a federal civil case, counted from the day the defendant was served, for the litigation page. The
 * counts are the Federal Rules of Civil Procedure's own (read at law.cornell.edu, December 2026), and Rule 6(a) says how
 * to count: leave out the day itself, count every day after it, and if the last one is a Saturday, a Sunday or a legal
 * holiday, go on in the same direction to the next day that isn't. Days are "2027-06-14".
 */

export type DueId = "served" | "answer" | "plan" | "disclosures" | "order";
export interface Due {
  id: DueId;
  name: string;
  day: string;
  /** The day the count itself ends on, when the courts are closed then. */
  landed: string | null;
  rule: string;
  href: string;
  /** How it was counted. */
  why: string;
}

const HOLIDAYS: Record<string, string> = { "01-01": "New Year’s Day", "06-19": "Juneteenth", "07-04": "Independence Day", "11-11": "Veterans Day", "12-25": "Christmas" };
const FLOATING: Record<number, string> = { 1: "Martin Luther King Jr. Day", 2: "Washington’s Birthday", 5: "Memorial Day", 9: "Labor Day", 10: "Columbus Day", 11: "Thanksgiving" };

/** Why the courts are closed on a day: "Saturday", "Labor Day". Null when they're open. */
export function closed(day: string): string | null {
  if (isHoliday(day)) {
    // The day itself, or the weekday a weekend's holiday is kept on.
    const fixed = [day, addDays(day, 1), addDays(day, -1)].map((d) => HOLIDAYS[d.slice(5)]).find(Boolean);
    const month = Number(day.slice(5, 7));
    return fixed && !(weekday(day) === 1 && FLOATING[month] && !HOLIDAYS[day.slice(5)] && !HOLIDAYS[addDays(day, -1).slice(5)]) ? fixed : (FLOATING[month] ?? fixed ?? null);
  }
  return { 0: "Sunday", 6: "Saturday" }[weekday(day)] ?? null;
}

/** `n` days from `day`, then on in the same direction until the courts are open. */
export function count(day: string, n: number): { day: string; landed: string | null } {
  const last = addDays(day, n);
  let d = last;
  while (closed(d)) d = addDays(d, n < 0 ? -1 : 1);
  return { day: d, landed: d === last ? null : last };
}

const said = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
export const say = (day: string) => said.format(new Date(`${day}T00:00:00Z`));

/** "Day 21 is Monday, July 5, and the courts are closed for Independence Day, so it's the next day they're open." */
function moved(landed: string | null, back = false): string {
  if (!landed) return "";
  const names: string[] = [];
  for (let d = landed; closed(d); d = addDays(d, back ? -1 : 1)) names.push(closed(d)!);
  const holidays = [...new Set(names)].filter((n) => n !== "Saturday" && n !== "Sunday");
  const holiday = holidays[0];
  const weekend = ["Saturday", "Sunday"].includes(closed(landed)!);
  const because = !weekend ? `, ${holiday}` : holiday ? `, and the ${back ? "Friday" : "Monday"} ${back ? "before" : "after"} is ${holiday}` : "";
  return ` The count ends on ${say(landed)}${because}, so it moves ${back ? "back" : "on"} to a day the courts are open.`;
}

const RULE = (n: number) => `https://www.law.cornell.edu/rules/frcp/rule_${n}`;

export function firstNinety(served: string): Due[] {
  const answer = count(served, 21);
  // Whoever answers has appeared, so the judge's clock is the earlier of two: 90 days from service, 60 from that.
  const byService = count(served, 90);
  const byAnswer = count(answer.day, 60);
  const first = byAnswer.day <= byService.day;
  const order = first ? byAnswer : byService;
  const plan = count(order.day, -21);
  const disclosures = count(plan.day, 14);
  return [
    { id: "served", name: "Served", day: served, landed: null, rule: "Rule 6(a)(1)", href: RULE(6), why: "Day zero. The day itself isn’t counted; every day after it is, weekends included." },
    { id: "answer", name: "Answer due", ...answer, rule: "Rule 12(a)(1)", href: RULE(12), why: `21 days after service.${moved(answer.landed)}` },
    { id: "plan", name: "Plan discovery", ...plan, rule: "Rule 26(f)(1)", href: RULE(26), why: `Both sides meet at least 21 days before the scheduling order is due, counted backward.${moved(plan.landed, true)}` },
    { id: "disclosures", name: "First disclosures", ...disclosures, rule: "Rule 26(a)(1)(C)", href: RULE(26), why: `14 days after you meet.${moved(disclosures.landed)}` },
    {
      id: "order",
      name: "Scheduling order",
      ...order,
      rule: "Rule 16(b)(2)",
      href: RULE(16),
      why: `${first ? "60 days after you answer, which comes before 90 days after service." : "90 days after service, which comes before 60 days after you answer."}${moved(order.landed)}`,
    },
  ];
}

/** Every day from service to the last date, for drawing. */
export function everyDay(dues: Due[]): string[] {
  const [first, last] = [dues[0]!.day, dues.at(-1)!.day];
  return Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDays(first, i));
}
