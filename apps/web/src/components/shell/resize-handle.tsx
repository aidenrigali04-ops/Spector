"use client";

import { cn } from "@/lib/cn";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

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
export function keyWidth(key: string, value: number, { min, max, step, side = "right" }: Limits): number | null {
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
  /** The panel's width in px. */
  value: number;
  min: number;
  max: number;
  /** Arrow-key step in px. Default 16. */
  step?: number;
  /** Where the panel is relative to the handle. Default right. */
  side?: PanelSide;
  /** The id of the panel it resizes. */
  controls?: string;
  onChange: (width: number) => void;
  className?: string;
}

/**
 * A vertical splitter between two regions: focusable, arrow keys resize, Home and End jump to the limits,
 * and a mouse, pen or finger can drag it. The visible line is 1px; the grab area is 12px wide (44px tall
 * at least, since it spans the panel).
 */
export function ResizeHandle({ label, value, min, max, step = 16, side = "right", controls, onChange, className }: ResizeHandleProps) {
  const drag = useRef<{ x: number; width: number; id: number } | null>(null);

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
    drag.current = { x: e.clientX, width: value, id: e.pointerId };
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const delta = e.clientX - d.x;
    const next = clampWidth(side === "right" ? d.width - delta : d.width + delta, min, max);
    if (next !== value) onChange(next);
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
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
        "group relative z-10 -mx-1.5 flex w-3 shrink-0 cursor-col-resize touch-none justify-center select-none",
        "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-ring",
        className,
      )}
    >
      <span
        aria-hidden
        className="h-full w-px bg-border transition-colors group-hover:w-0.5 group-hover:bg-primary group-focus-visible:w-0.5 group-focus-visible:bg-primary group-active:bg-primary"
      />
    </div>
  );
}
