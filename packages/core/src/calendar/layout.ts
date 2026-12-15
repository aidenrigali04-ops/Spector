/*
 * Laying a day out as Google Calendar does: timed events placed by the firm's clock, side by side where
 * they overlap; all-day items packed into rows above the hours, with "+N more" on a crowded day.
 */
import { zonedTime } from "../crm/time";
import { addDays, wallMinutes } from "./week";

const DAY_MINUTES = 24 * 60;
/** The least height an event is drawn at, so a five-minute call can still be read and clicked. */
export const MIN_EVENT_MINUTES = 15;

export interface TimedEvent {
  id: string;
  startsAt: string;
  endsAt: string;
}

export interface Placed {
  id: string;
  /** Minutes from midnight on the firm's clock to the top of the block. */
  top: number;
  height: number;
  column: number;
  /** How many columns the block's group of overlapping events uses. */
  columns: number;
  /** How many columns the block spreads across: 1, or more where the columns to its right are free. */
  span: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** The events' parts that fall on a day, set side by side where they overlap. */
export function placeTimed(events: TimedEvent[], day: string, timeZone: string): Placed[] {
  const dayStart = Date.parse(zonedTime(day, "00:00", timeZone));
  const dayEnd = Date.parse(zonedTime(addDays(day, 1), "00:00", timeZone));

  const pieces = events
    .map((e) => ({ id: e.id, start: Date.parse(e.startsAt), end: Date.parse(e.endsAt) }))
    .filter((e) => e.end > dayStart && e.start < dayEnd)
    .map((e) => {
      const continuesBefore = e.start < dayStart;
      const continuesAfter = e.end > dayEnd;
      const top = continuesBefore ? 0 : wallMinutes(new Date(e.start), timeZone);
      // An event ending at midnight ends at the bottom of the day, not at minute 0.
      const bottom = e.end >= dayEnd ? DAY_MINUTES : wallMinutes(new Date(e.end), timeZone);
      const height = Math.max(MIN_EVENT_MINUTES, bottom - top);
      return { id: e.id, top, height, continuesBefore, continuesAfter };
    })
    .sort((a, b) => a.top - b.top || b.height - a.height || a.id.localeCompare(b.id));

  const placed: Placed[] = [];
  let cluster: Placed[] = [];
  let columnBottoms: number[] = [];
  let clusterBottom = -1;

  const closeCluster = () => {
    for (const p of cluster) {
      p.columns = columnBottoms.length;
      // Spread right across columns that hold nothing overlapping this block.
      for (let c = p.column + 1; c < p.columns; c++) {
        const blocked = cluster.some((o) => o.column === c && o.top < p.top + p.height && p.top < o.top + o.height);
        if (blocked) break;
        p.span += 1;
      }
    }
    placed.push(...cluster);
    cluster = [];
    columnBottoms = [];
  };

  for (const piece of pieces) {
    if (piece.top >= clusterBottom) closeCluster();
    let column = columnBottoms.findIndex((bottom) => bottom <= piece.top);
    if (column < 0) column = columnBottoms.push(0) - 1;
    columnBottoms[column] = piece.top + piece.height;
    clusterBottom = Math.max(clusterBottom, piece.top + piece.height);
    cluster.push({ ...piece, column, columns: 1, span: 1 });
  }
  closeCluster();
  return placed;
}

export interface AllDayItem {
  id: string;
  startDate: string;
  /** Exclusive, as in iCalendar: an item on Dec 11 alone ends Dec 12. */
  endDate: string;
  /** Where it goes among its day's items: one without it (all day) first, then by it (when a timed one starts). */
  order?: string;
  /** One that must be seen, as an open deadline must: it's placed before everything else. */
  first?: boolean;
}

export interface AllDayPlaced {
  id: string;
  row: number;
  /** The index of its first day on screen. */
  start: number;
  span: number;
}

/**
 * Packs all-day items into rows over the days on screen. A day that needs more than `rows` shows one
 * row fewer and counts what it hides as "+N more"; an item is shown only where it fits on every day it spans.
 */
export function packAllDay(items: AllDayItem[], days: string[], rows = 3): { placed: AllDayPlaced[]; more: Record<string, number> } {
  const first = days[0]!;
  const afterLast = addDays(days.at(-1)!, 1);
  const spans = items
    .filter((i) => i.endDate > first && i.startDate < afterLast)
    .map((i) => {
      const start = i.startDate <= first ? 0 : days.indexOf(i.startDate);
      const end = i.endDate >= afterLast ? days.length : days.indexOf(i.endDate);
      return { id: i.id, start, span: end - start, order: i.order ?? "", first: i.first ?? false };
    })
    .sort((a, b) => Number(b.first) - Number(a.first) || a.start - b.start || b.span - a.span || (a.order < b.order ? -1 : a.order > b.order ? 1 : 0) || a.id.localeCompare(b.id));

  const taken: boolean[][] = [];
  const packed = spans.map(({ id, start, span }) => {
    const s = { id, start, span };
    let row = 0;
    while (Array.from({ length: s.span }, (_, k) => taken[row]?.[s.start + k]).some(Boolean)) row += 1;
    taken[row] ??= [];
    for (let k = 0; k < s.span; k++) taken[row]![s.start + k] = true;
    return { ...s, row };
  });

  const covering = (day: number) => packed.filter((p) => p.start <= day && day < p.start + p.span);
  const visibleRows = days.map((_, d) => (covering(d).length > rows ? rows - 1 : rows));
  const placed = packed.filter((p) => Array.from({ length: p.span }, (_, k) => p.row < visibleRows[p.start + k]!).every(Boolean));
  const more: Record<string, number> = {};
  days.forEach((day, d) => {
    const hidden = covering(d).filter((p) => !placed.includes(p)).length;
    if (hidden) more[day] = hidden;
  });
  return { placed, more };
}
