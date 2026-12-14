"use client";

import { clsx } from "clsx";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Dialog } from "../ui";

/*
 * Insert > Table: Google Docs' grid picker, up to 20 × 20, columns first ("3 × 4" is three columns,
 * four rows). Pointing at a square sizes the table and a click puts it in. By keyboard the grid is
 * one tab stop: the arrows grow or shrink it (Home and End to a row's first and last square, Page Up
 * and Page Down to the top and bottom), the size is said as it changes, and Enter or Space puts the
 * table in at the caret. Only a pointer that moves sizes it: one resting where the picker opened
 * (the browser says it entered the square under it) leaves the keyboard's size alone.
 */

export const TABLE_PICKER_MAX = 20;

export interface TableSize {
  cols: number;
  rows: number;
}

export function TablePicker({
  open,
  onOpenChange,
  onPick,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The size picked: the picker closes, then the table goes in. */
  onPick: (size: TableSize) => void;
  onCloseAutoFocus: (event: Event) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Insert table"
      width={536}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      {/* A new picker, at 1 × 1, each time it opens. */}
      {open ? <Grid onPick={onPick} /> : null}
    </Dialog>
  );
}

const SIDE = Array.from({ length: TABLE_PICKER_MAX }, (_, i) => i + 1);
const clamp = (n: number) => Math.min(TABLE_PICKER_MAX, Math.max(1, n));

function Grid({ onPick }: { onPick: (size: TableSize) => void }) {
  const [size, setSize] = useState<TableSize>({ cols: 1, rows: 1 });
  const grid = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  /** Sizes the table to the square the pointer moved onto; the first report only says where it is. */
  const onPointerMove = (event: PointerEvent, to: TableSize) => {
    const last = pointer.current;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (!last || (last.x === event.clientX && last.y === event.clientY)) return;
    if (to.cols !== size.cols || to.rows !== size.rows) setSize(to);
  };

  const moveTo = (next: TableSize) => {
    const to = { cols: clamp(next.cols), rows: clamp(next.rows) };
    setSize(to);
    grid.current
      ?.querySelector<HTMLElement>(`[data-cols="${to.cols}"][data-rows="${to.rows}"]`)
      ?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { cols, rows } = size;
    const moves: Record<string, TableSize> = {
      ArrowRight: { cols: cols + 1, rows },
      ArrowLeft: { cols: cols - 1, rows },
      ArrowDown: { cols, rows: rows + 1 },
      ArrowUp: { cols, rows: rows - 1 },
      Home: { cols: 1, rows },
      End: { cols: TABLE_PICKER_MAX, rows },
      PageUp: { cols, rows: 1 },
      PageDown: { cols, rows: TABLE_PICKER_MAX },
    };
    const next = moves[event.key];
    if (next) {
      event.preventDefault();
      moveTo(next);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onPick(size);
    }
  };

  return (
    <div>
      <div
        ref={grid}
        role="grid"
        aria-label="Table size"
        aria-multiselectable="true"
        aria-rowcount={TABLE_PICKER_MAX}
        aria-colcount={TABLE_PICKER_MAX}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-1"
      >
        {SIDE.map((rows) => (
          <div key={rows} role="row" aria-rowindex={rows} className="flex gap-1">
            {SIDE.map((cols) => {
              const inside = cols <= size.cols && rows <= size.rows;
              const current = cols === size.cols && rows === size.rows;
              return (
                <div
                  key={cols}
                  role="gridcell"
                  aria-colindex={cols}
                  aria-selected={inside}
                  aria-label={`${cols} × ${rows}`}
                  tabIndex={current ? 0 : -1}
                  data-cols={cols}
                  data-rows={rows}
                  onPointerMove={(event) => onPointerMove(event, { cols, rows })}
                  onClick={() => onPick({ cols, rows })}
                  className={clsx(
                    "size-5 shrink-0 cursor-pointer rounded-xs border outline-none",
                    "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cta",
                    inside ? "border-cta bg-cta/15" : "border-line-strong bg-paper",
                  )}
                />
              );
            })}
          </div>
        ))}
      </div>
      <p aria-live="polite" className="mt-3 text-sm text-ink-2 tabular-nums">
        {size.cols} × {size.rows}
      </p>
    </div>
  );
}
