import { isDay } from "./dates";

/*
 * The billing Overview's groups and periods (M5, Slice 5b). Browser-safe; the server's queries use the same bounds, so a
 * bar and the list it opens agree.
 */

const plus = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** What is owed, by how long past its due date. `from` and `to` are days past due; not due yet is 0 and under. */
export const AGING = [
  { key: "current", label: "Not due yet", from: null, to: 0 },
  { key: "d1_30", label: "1–30 days", from: 1, to: 30 },
  { key: "d31_60", label: "31–60 days", from: 31, to: 60 },
  { key: "d61_90", label: "61–90 days", from: 61, to: 90 },
  { key: "over_90", label: "Over 90 days", from: 91, to: null },
] as const;
export type AgingKey = (typeof AGING)[number]["key"];

export function agingKey(daysPastDue: number): AgingKey {
  return AGING.find((a) => a.to === null || daysPastDue <= a.to)!.key;
}

/** The due dates in a group, as the invoice list filters them. */
export function agingDueRange(key: AgingKey, today: string): { dueFrom: string | null; dueTo: string | null } {
  const { from, to } = AGING.find((a) => a.key === key)!;
  return { dueFrom: to === null ? null : plus(today, -to), dueTo: from === null ? null : plus(today, -from) };
}

/** Unbilled work, by how long ago it was done. */
export const WORK_AGES = [
  { key: "w0_30", label: "Last 30 days", to: 30 },
  { key: "w31_60", label: "31–60 days ago", to: 60 },
  { key: "w61_90", label: "61–90 days ago", to: 90 },
  { key: "over_90", label: "Over 90 days ago", to: null },
] as const;
export type WorkAgeKey = (typeof WORK_AGES)[number]["key"];

export function workAgeKey(daysAgo: number): WorkAgeKey {
  return WORK_AGES.find((a) => a.to === null || daysAgo <= a.to)!.key;
}

export const OVERVIEW_PERIODS = [
  { value: "months12", label: "Last 12 months" },
  { value: "year", label: "This year" },
  { value: "days90", label: "Last 90 days" },
] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number]["value"];

export function parseOverviewPeriod(value: unknown): OverviewPeriod {
  return OVERVIEW_PERIODS.find((p) => p.value === value)?.value ?? "months12";
}

/** The last twelve months, oldest first, as YYYY-MM: this month and the eleven before it. */
export function lastTwelveMonths(today: string): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7));
}

/** The first day a period takes in. */
export function periodStart(period: OverviewPeriod, today: string): string {
  if (!isDay(today)) throw new Error("not a day");
  if (period === "year") return `${today.slice(0, 4)}-01-01`;
  return period === "days90" ? plus(today, -89) : `${lastTwelveMonths(today)[0]}-01`;
}

/** Part of a whole in tenths of a percent, or null when there is no whole to take it of. */
export function ratePermille(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part * 1000) / whole) : null;
}

/** "92.5%", or a dash when there is nothing to divide by. */
export function formatRate(permille: number | null): string {
  if (permille === null) return "—";
  return `${(permille / 10).toFixed(permille % 10 === 0 ? 0 : 1)}%`;
}

/** Round amounts up a chart's side, from 0 to at least the largest: four steps at most, in cents. */
export function moneyTicks(largestCents: number): number[] {
  if (largestCents <= 0) return [0];
  const rough = Math.max(largestCents / 4, 100);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough && Number.isInteger(n))!;
  return Array.from({ length: Math.ceil(largestCents / step) + 1 }, (_, i) => i * step);
}

/** An amount beside a chart: "$0", "$500", "$2.5K", "$1.2M". */
export function shortMoney(cents: number): string {
  const dollars = cents / 100;
  const [n, unit] = Math.abs(dollars) >= 1_000_000 ? [dollars / 1_000_000, "M"] : Math.abs(dollars) >= 1000 ? [dollars / 1000, "K"] : [dollars, ""];
  const text = Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(Math.abs(n)).toString() : Math.abs(n).toFixed(1).replace(/\.0$/, "");
  return `${n < 0 ? "−" : ""}$${text}${unit}`;
}
