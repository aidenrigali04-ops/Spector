/*
 * The arithmetic of the billable hours calculator, with nothing of the page in it. The starting numbers are a day from
 * Yale Law School's "The Truth About the Billable Hour": 47 working weeks (three of vacation and two of holidays off),
 * and 7.5 billable hours out of ten at work. 86% is the share of billable work that firms in Clio's data invoice.
 */
export interface HoursPlan {
  /** Hours a year. */
  target: number;
  /** Weeks away: vacation, holidays, sick days. */
  off: number;
  /** Days worked in a week. */
  days: number;
  /** How much of the time at work is billable, in percent. */
  share: number;
  /** When the day starts, in minutes after midnight. */
  start: number;
  /** How much of the recorded time reaches an invoice, in percent. */
  keep: number;
  /** Dollars an hour. */
  rate: number;
  /** The target counts hours on invoices, after write-downs, and not the hours recorded. */
  invoiced: boolean;
}
export const START: HoursPlan = { target: 1800, off: 5, days: 5, share: 75, start: 510, keep: 86, rate: 300, invoiced: false };

type Num = Exclude<keyof HoursPlan, "invoiced">;
export const LIMITS: Record<Num, { min: number; max: number; step: number }> = {
  target: { min: 500, max: 3000, step: 10 },
  off: { min: 0, max: 16, step: 0.5 },
  days: { min: 3, max: 7, step: 1 },
  share: { min: 25, max: 100, step: 1 },
  start: { min: 360, max: 660, step: 30 },
  keep: { min: 50, max: 100, step: 1 },
  rate: { min: 25, max: 2500, step: 5 },
};
const within = (key: Num, n: number) => {
  const { min, max, step } = LIMITS[key];
  // A typed target or rate keeps its own last digit.
  const to = key === "target" || key === "rate" ? 1 : step;
  return Math.min(max, Math.max(min, Math.round(n / to) * to));
};

export interface Day {
  /** Working days in the year. */
  days: number;
  /** Hours to record in the year. */
  record: number;
  /** Billable hours, and hours at work, on each of those days. */
  bill: number;
  atWork: number;
  /** When the day ends, in minutes after midnight. It can pass 1440. */
  leave: number;
  /** Hours that reach an invoice, and what they come to. */
  invoiced: number;
  worth: number;
}
export function workOut(p: HoursPlan): Day {
  const days = (52 - p.off) * p.days;
  const record = p.invoiced ? p.target / (p.keep / 100) : p.target;
  const bill = record / days;
  const atWork = bill / (p.share / 100);
  const invoiced = record * (p.keep / 100);
  return { days, record, bill, atWork, leave: p.start + atWork * 60, invoiced, worth: invoiced * p.rate };
}

/** A change to the plan, and how much sooner it ends the day. */
export interface Lever {
  id: "share" | "target" | "notes" | "saturday" | "week";
  /** Minutes sooner, and when the day then ends. */
  saves: number;
  leave: number;
}
/** Minutes a day of finished work that never reach a timesheet, in the lever about writing them down. */
export const FORGOTTEN = 12;
export function levers(p: HoursPlan): Lever[] {
  const now = workOut(p);
  const leaves: [Lever["id"], number | null][] = [
    ["share", p.share + 5 <= 100 ? workOut({ ...p, share: p.share + 5 }).leave : null],
    ["target", p.target - 100 >= LIMITS.target.min ? workOut({ ...p, target: p.target - 100 }).leave : null],
    ["notes", p.start + ((now.bill - FORGOTTEN / 60) / (p.share / 100)) * 60],
    ["saturday", p.days < 6 ? p.start + (now.record / (now.days + 12) / (p.share / 100)) * 60 : null],
    ["week", p.off >= 1 ? workOut({ ...p, off: p.off - 1 }).leave : null],
  ];
  return leaves
    .flatMap(([id, leave]) => (leave === null ? [] : [{ id, leave, saves: now.leave - leave }]))
    .sort((a, b) => b.saves - a.saves);
}

export interface Pace {
  /** Hours you'd have by that day at an even pace, and how far ahead of it you are (or behind, below zero). */
  expected: number;
  ahead: number;
  /** Working days left, and the billable hours each one needs. */
  daysLeft: number;
  bill: number;
  leave: number;
}
/** Where `hours` recorded by a day of the year leaves the rest of it. Time off is taken as spread evenly. */
export function pace(p: HoursPlan, hours: number, on: string): Pace | null {
  const at = Date.parse(`${on}T00:00:00Z`);
  if (Number.isNaN(at)) return null;
  const year = new Date(at).getUTCFullYear();
  const from = Date.UTC(year, 0, 1);
  const gone = (at - from) / (Date.UTC(year + 1, 0, 1) - from);
  const { days, record } = workOut(p);
  const daysLeft = days * (1 - gone);
  const bill = Math.max(0, record - hours) / daysLeft;
  return { expected: record * gone, ahead: hours - record * gone, daysLeft, bill, leave: p.start + (bill / (p.share / 100)) * 60 };
}

/* ---------- In words ---------- */

/** A time of day to the nearest five minutes: "6:45 PM". */
export function clock(minutes: number): string {
  const m = Math.round(minutes / 5) * 5;
  const h = Math.floor(m / 60) % 24;
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export const tenths = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const whole = (n: number) => Math.round(n).toLocaleString("en-US");
/** "4 hours 15 minutes", to the nearest five. */
export function stretch(minutes: number): string {
  const m = Math.round(minutes / 5) * 5;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return [h ? `${h} ${h === 1 ? "hour" : "hours"}` : "", rest || !h ? `${rest} minutes` : ""].filter(Boolean).join(" ");
}

/* ---------- In the address ---------- */

const NAMES: Record<Num, string> = { target: "target", off: "weeks-off", days: "days", share: "billable", start: "start", keep: "invoiced", rate: "rate" };
/** What differs from the starting numbers, so an untouched calculator keeps a clean address. */
export function toQuery(p: HoursPlan): string {
  const q = new URLSearchParams();
  for (const key of Object.keys(NAMES) as Num[]) if (p[key] !== START[key]) q.set(NAMES[key], String(p[key]));
  if (p.invoiced) q.set("counts", "invoiced");
  const s = q.toString();
  return s ? `?${s}` : "";
}
export function fromQuery(search: string): HoursPlan {
  const q = new URLSearchParams(search);
  const p = { ...START };
  for (const key of Object.keys(NAMES) as Num[]) {
    const n = Number.parseFloat(q.get(NAMES[key]) ?? "");
    if (Number.isFinite(n)) p[key] = within(key, n);
  }
  p.invoiced = q.get("counts") === "invoiced";
  return p;
}
export const fits = (key: Num, n: number) => Number.isFinite(n) && n >= LIMITS[key].min && n <= LIMITS[key].max;
