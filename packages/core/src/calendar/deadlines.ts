/*
 * Deadlines (M2, Slice 3): counting from a trigger, moving the deadlines on a trigger when its date changes, and the
 * words the card uses. Counts are in calendar days; a last day on a Saturday or Sunday moves to the next weekday in
 * the direction of counting (Fed. R. Civ. P. 6(a)(1)(C)). Court holidays and court days wait for the rules engine
 * (Phase 6), and a lawyer reviews every moved date. Dates are YYYY-MM-DD, worked in UTC.
 */
import { addDays } from "./week";

const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const utc = (date: string) => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day);
};

/** Days from `from` to `to`: positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY);
}

/** "Nov 20, 2026". */
export function shortDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** Off a Saturday or Sunday, one day at a time in `direction` (1 later, −1 earlier). */
function offWeekend(date: string, direction: 1 | -1): { date: string; rolled: boolean } {
  let d = date;
  while ([0, 6].includes(new Date(utc(d)).getUTCDay())) d = addDays(d, direction);
  return { date: d, rolled: d !== date };
}

/** The trigger plus `days` calendar days, moved off a weekend the way it counts. */
export function countFrom(trigger: string, days: number): { date: string; rolled: boolean } {
  return offWeekend(addDays(trigger, days), days < 0 ? -1 : 1);
}

export interface OnTrigger {
  id: string;
  title: string;
  /** The day it's due now. */
  date: string;
  /** How many days it counts from the trigger, when it was counted. */
  countDays: number | null;
}

export interface TriggerMove {
  id: string;
  title: string;
  from: string;
  to: string;
  /** Whether it was moved off a weekend. */
  rolled: boolean;
}

/**
 * Where each deadline on a trigger goes when the trigger moves from `from` to `to`: a counted one is counted again;
 * one without a count moves by the trigger's change, and off a weekend to the Friday before (the safe side, since
 * which way it counts isn't known).
 */
export function triggerMoves(deadlines: OnTrigger[], from: string, to: string): TriggerMove[] {
  const shift = daysBetween(from, to);
  return deadlines.map((d) => {
    const moved = d.countDays === null ? offWeekend(addDays(d.date, shift), -1) : countFrom(to, d.countDays);
    return { id: d.id, title: d.title, from: d.date, to: moved.date, rolled: moved.rolled };
  });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** How far off an open deadline is: "Due today", "Due in 3 days", "2 days overdue". */
export function dueIn(due: string, today: string): string {
  const days = daysBetween(today, due);
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days > 1) return `Due in ${days} days`;
  return `${plural(-days, "day")} overdue`;
}

/** "21 days after Motion served (Nov 20, 2026)". */
export function countSentence(days: number, triggerEvent: string, triggerDate: string): string {
  return `${plural(Math.abs(days), "day")} ${days < 0 ? "before" : "after"} ${triggerEvent} (${shortDate(triggerDate)})`;
}
