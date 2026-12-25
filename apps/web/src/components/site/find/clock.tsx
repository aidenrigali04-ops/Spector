"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import type { Blocks } from "./areas";

/** How wide the days are laid out, so every count makes whole rows. */
export const COLUMNS: Record<number, number> = { 10: 5, 21: 7, 30: 10, 52: 13, 90: 15, 104: 13, 180: 20 };

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/**
 * A deadline as blocks, one for each day or week, and a slider for how long you wait. The figure is what's left. The
 * slider says all of it in words, so the figure and the blocks are drawn only.
 */
export function Days({ big, blocks, children }: { /** "30 days", as the page opens. */ big: string; blocks: Blocks; children: ReactNode }) {
  const { n, unit, ends } = blocks;
  const [gone, setGone] = useState(0);
  const left = n - gone;
  const [figure, word] = gone === 0 ? big.split(" ") : [String(left), left === 1 ? unit : `${unit}s`];
  return (
    <div className="clock">
      <div>
        <p aria-hidden="true" className="clock-figure">
          <b data-one={figure!.startsWith("1") ? "" : undefined}>{figure}</b>
          {left === 0 ? "Too late." : gone === 0 ? word : `${word} left`}
        </p>
        {children}
      </div>
      <div>
        <div aria-hidden="true" className="days" data-n={n} style={{ "--cols": COLUMNS[n] ?? 10 } as CSSProperties}>
          {Array.from({ length: n }, (_, i) => (
            <i key={i} data-gone={i < gone ? "" : undefined}>
              {n <= 30 ? i + 1 : null}
            </i>
          ))}
        </div>
        <p className="days-ends">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </p>
        <label className="days-wait">
          <span>{gone === 0 ? "If you start today" : `If you wait ${count(gone, unit)}`}</span>
          <input type="range" className="scrub" min={0} max={n} value={gone} onChange={(e) => setGone(Number(e.target.value))} aria-valuetext={`${count(gone, unit)}, ${left === 0 ? "too late" : `${count(left, unit)} left`}`} />
        </label>
      </div>
    </div>
  );
}
