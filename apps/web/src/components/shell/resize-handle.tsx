"use client";

import { cn } from "@/lib/cn";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/** Which side of the handle the resized panel is on. A right-hand panel grows as the handle moves left. */
export type PanelSide = "left" | "right";

interface Limits {
  min: number;
  max: number;
  step: number;
  side?: PanelSide;
}

/** A width inside the limits, rounded to a whole pixel. If max < min (a very narrow window), min wins. */
export function clampWidth(width: number, min: number, max: number): number {
  return Math.round(Math.max(min, Math.min(max, width)));
}

/**
 * The width a key gives (the WAI-ARIA window splitter pattern): Left and Right move the handle one step,
 * Home and End jump to the smallest and largest panel. Null for any other key.
 */
export function keyWidth(
  key: string,
  value: number,
  { min, max, step, side = "right" }: Limits,
): number | null {
  const grow = side === "right" ? "ArrowLeft" : "ArrowRight";
  const shrink = side === "right" ? "ArrowRight" : "ArrowLeft";
  if (key === grow) return clampWidth(value + step, min, max);
  if (key === shrink) return clampWidth(value - step, min, max);
  if (key === "Home") return min;
  if (key === "End") return Math.max(min, max);
  return null;
}

export interface ResizeHandleProps {
  /** Names the handle, e.g. "Resize preview". */
  label: string;
  /** The panel's stored width in px. */
  value: number;
  min: number;
  max: number;
  /** Arrow-key step in px. Default 16. */
  step?: number;
  /** Where the panel is relative to the handle. Default right. */
  side?: PanelSide;
  /** The id of the panel it resizes. */
  controls?: string;
  /** A new width to keep: each key press, and the end of a drag (pointer-up). */
  onChange: (width: number) => void;
  /** The width while a drag is under way (every move), or null when it ends. Not for storing. */
  onDrag?: (width: number | null) => void;
  className?: string;
}

/**
 * A vertical splitter between two regions: focusable, arrow keys resize, Home and End jump to the limits,
 * and a mouse, pen or finger can drag it. It takes no width in the layout: the visible line is 1px, and an
 * invisible 44px grab area is centred on it, reaching 22px into each neighbour (both keep at least 24px of
 * padding there, so it covers no control). A drag shows its width through `onDrag` and stores it once, on
 * pointer-up.
 */
export function ResizeHandle({
  label,
  value,
  min,
  max,
  step = 16,
  side = "right",
  controls,
  onChange,
  onDrag,
  className,
}: ResizeHandleProps) {
  const drag = useRef<{ x: number; width: number; id: number; last: number } | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const next = keyWidth(e.key, value, { min, max, step, side });
    if (next === null) return;
    e.preventDefault();
    if (next !== value) onChange(next);
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, width: value, id: e.pointerId, last: value };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const delta = e.clientX - d.x;
    const next = clampWidth(side === "right" ? d.width - delta : d.width + delta, min, max);
    if (next === d.last) return;
    d.last = next;
    setDragging(next);
    onDrag?.(next);
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (d?.id !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setDragging(null);
    onDrag?.(null);
    if (d.last !== value) onChange(d.last);
  }

  return (
    <div className={cn("relative w-px shrink-0 bg-line-strong", className)}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={shown}
        aria-valuemin={min}
        aria-valuemax={Math.max(min, max)}
        aria-controls={controls}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={end}
        onPointerCancel={end}
        className={cn(
          // 44px grab area centred on the 1px line (WCAG 2.5.8 and the 44px rule).
          "group absolute inset-y-0 left-1/2 z-10 flex w-11 -translate-x-1/2 cursor-col-resize touch-none justify-center select-none",
          "outline-hidden",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "h-full w-px transition-colors motion-reduce:transition-none",
            "group-hover:w-0.5 group-hover:bg-cta group-focus-visible:w-1 group-focus-visible:bg-ring group-active:bg-cta",
            "forced-colors:group-focus-visible:bg-[Highlight]",
          )}
        />
      </div>
    </div>
  );
}
