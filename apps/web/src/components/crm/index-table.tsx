"use client";

import { scrollWithin } from "@/lib/scroll-within";
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, toggleSort, type SortDir, type SortSpec } from "@spector/core";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useKeptScroll } from "./kept-scroll";
import { Checkbox, Skeleton } from "../ui";

export interface IndexColumn<R> {
  key: string;
  header: string;
  /** The column's width in pixels. Content that doesn't fit is cut short with an ellipsis. */
  width: number;
  align?: "left" | "right";
  /** Sortable columns: the key the URL uses, and the way a first click sorts. */
  sort?: { key: string; first: SortDir };
  render: (row: R) => React.ReactNode;
}

interface RowState {
  /** The row the keyboard is on: its controls are the ones Tab reaches. */
  active: boolean;
  /** Says something to screen readers, like "Copied". */
  announce: (text: string) => void;
}

const RowContext = createContext<RowState>({ active: false, announce: () => {} });
export const useRow = () => useContext(RowContext);

/** Each row sets its background once; cells paint it opaquely, so the sticky ones cover what scrolls under them. */
const ROW = "group/row scroll-mt-9 scroll-mb-2 [--row-bg:var(--paper)] hover:[--row-bg:var(--surface)] data-[selected]:[--row-bg:var(--cta-soft)] data-[open]:[--row-bg:var(--cta-soft)]";
const CELL = "h-10 border-b border-line bg-[var(--row-bg)] px-3 text-sm whitespace-nowrap transition-colors duration-[var(--dur-fast)]";
/** Plain data cells cut long values short; the name cell does its own, so its edge shadow can show. */
const DATA = "overflow-hidden text-ellipsis";
const HEAD = "sticky top-0 h-9 border-b border-line bg-paper px-3 text-left text-xs font-medium whitespace-nowrap text-muted";
const EDGE =
  "after:pointer-events-none after:absolute after:inset-y-0 after:-right-3 after:w-3 after:opacity-0 after:shadow-[inset_6px_0_6px_-6px_rgb(14_20_34/0.14)] after:transition-opacity group-data-[scrolled]/table:after:opacity-100";
const SELECT_WIDTH = 40;
/** On a phone the table is a list: the name, with its facts under it (PhoneFacts), and nothing else. */
const PHONE_HIDDEN = "max-sm:hidden";
/** The last cell's least width: room for Edit columns. Wider when the columns leave room. */
const END_WIDTH = 48;
/** A step of the arrow keys on a header's edge. */
const RESIZE_STEP = 16;

/**
 * The index table. The header row and the first columns (select, an optional lead column such as a
 * matter's number, and the name) stay in place while the rest scrolls under them. As in HubSpot, a
 * name is a link to the record and Preview beside it opens the panel. Keys: j and k (or the arrows)
 * move, x selects, Space previews, Enter opens the record. With the preview open, moving follows along
 * in it. On a phone (a window under 640px) it's a list of 56-pixel rows: the name and two facts, no
 * checkboxes or Preview, and the header kept so a column still sorts.
 */
export function IndexTable<R extends { id: string }>({
  label,
  rows,
  lead,
  name,
  columns,
  sort,
  onSort,
  selected,
  onSelectedChange,
  openId,
  onPreview,
  pending = false,
  empty,
  onResize,
  end,
}: {
  label: string;
  rows: R[];
  /** A column before the name that stays in place with it: a matter's number. */
  lead?: IndexColumn<R>;
  /** The name column: what it shows, the plain name for labels, and the record it links to. */
  name: {
    header: string;
    width: number;
    sort?: { key: string; first: SortDir };
    render: (row: R) => React.ReactNode;
    text: (row: R) => string;
    href: (row: R) => string;
  };
  columns: IndexColumn<R>[];
  sort: SortSpec[];
  onSort: (next: SortSpec[]) => void;
  selected: ReadonlySet<string>;
  onSelectedChange: (next: Set<string>) => void;
  /** The row whose record is open in the preview. */
  openId?: string;
  onPreview: (row: R) => void;
  pending?: boolean;
  /** Shown inside the table when there are no rows, so the columns still say what goes here. */
  empty?: React.ReactNode;
  /** A column's new width, once a drag of its header's edge ends or the arrow keys on it pause. */
  onResize?: (key: string, width: number) => void;
  /** The header's last cell, which takes the room the columns leave: Edit columns. */
  end?: React.ReactNode;
}) {
  const [active, setActive] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  // Back returns to where the table was scrolled (Task 45).
  useKeptScroll(scroller);
  const body = useRef<HTMLTableSectionElement>(null);
  const [scrolled, setScrolled] = useState(false);

  const current = Math.min(active, Math.max(0, rows.length - 1));

  const announce = useCallback((text: string) => {
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(text), 50);
  }, []);

  const focusRow = useCallback((i: number) => {
    const row = body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[i];
    if (!row) return;
    row.querySelector<HTMLElement>("[data-row-focus]")?.focus({ preventScroll: true });
    scrollWithin(row, { block: "nearest" });
  }, []);

  const toggle = useCallback(
    (id: string) => {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onSelectedChange(next);
    },
    [selected, onSelectedChange],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || rows.length === 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu'], [role='listbox']")) return;
      const inTable = Boolean(target && scroller.current?.contains(target));
      const down = e.key === "j" || (e.key === "ArrowDown" && inTable);
      const up = e.key === "k" || (e.key === "ArrowUp" && inTable);
      if (down || up) {
        e.preventDefault();
        // From outside the table, the first press lands on the row you were on.
        const next = inTable ? Math.min(rows.length - 1, Math.max(0, current + (down ? 1 : -1))) : current;
        setActive(next);
        focusRow(next);
        if (openId && openId !== rows[next]!.id) onPreview(rows[next]!);
      } else if (e.key === "x" && (inTable || target === document.body)) {
        e.preventDefault();
        toggle(rows[current]!.id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, current, openId, onPreview, focusRow, toggle]);

  // When the preview closes, the keyboard goes back to the row it showed, unless it's busy elsewhere.
  const shown = useRef(openId);
  useEffect(() => {
    const closed = shown.current;
    shown.current = openId;
    if (!closed || openId) return;
    const i = rows.findIndex((r) => r.id === closed);
    const row = body.current?.querySelectorAll<HTMLTableRowElement>("tr[data-row]")[i];
    const focused = document.activeElement;
    if (i < 0 || !row || (focused && focused !== document.body && !row.contains(focused))) return;
    focusRow(i);
  }, [openId, rows, focusRow]);

  const onHeaderSort = (key: string, first: SortDir, e: React.MouseEvent) => onSort(toggleSort(sort, key, first, e.shiftKey));

  // A column being resized shows its new width at once; the address catches up when it's let go.
  const [live, setLive] = useState<{ key: string; base: number; width: number } | null>(null);
  const sized = (key: string, width: number) => (live && live.key === key && live.base === width ? live.width : width);
  const resizer = (key: string, label: string, base: number) =>
    onResize
      ? {
          label,
          width: sized(key, base),
          onLive: (width: number) => setLive({ key, base, width }),
          onCommit: (width: number) => onResize(key, width),
        }
      : undefined;
  const leadWidth = lead ? sized(lead.key, lead.width) : 0;
  const nameWidth = sized("name", name.width);
  const sizedColumns = columns.map((c) => ({ ...c, width: sized(c.key, c.width) }));

  const nameLeft = SELECT_WIDTH + leadWidth;
  const width = nameLeft + nameWidth + sizedColumns.reduce((sum, c) => sum + c.width, 0) + (end ? END_WIDTH : 0);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someSelected = rows.some((r) => selected.has(r.id));

  return (
    <div
      ref={scroller}
      onScroll={(e) => setScrolled(e.currentTarget.scrollLeft > 0)}
      data-scrolled={scrolled || undefined}
      className="group/table scroll-quiet @container min-h-0 flex-1 overflow-auto"
    >
      <table aria-label={label} aria-busy={pending || undefined} style={{ width, minWidth: "100%" }} className="table-fixed border-separate border-spacing-0 max-sm:w-full!">
        <thead>
          <tr>
            <th scope="col" style={{ width: SELECT_WIDTH }} className={clsx(HEAD, PHONE_HIDDEN, "left-0 z-[4] pr-0 pl-4")}>
              <Checkbox
                aria-label="Select all on this page"
                data-select-all
                checked={allSelected ? true : someSelected ? "indeterminate" : false}
                disabled={rows.length === 0}
                onCheckedChange={() => onSelectedChange(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
              />
            </th>
            {lead ? (
              <SortHeader
                label={lead.header}
                width={leadWidth}
                left={SELECT_WIDTH}
                align={lead.align}
                spec={lead.sort}
                sort={sort}
                onSort={onHeaderSort}
                resize={resizer(lead.key, lead.header, lead.width)}
                className={clsx("z-[4]", PHONE_HIDDEN)}
              />
            ) : null}
            <SortHeader
              label={name.header}
              width={nameWidth}
              left={nameLeft}
              spec={name.sort}
              sort={sort}
              onSort={onHeaderSort}
              resize={resizer("name", name.header, name.width)}
              className={clsx("z-[4] max-sm:left-0! max-sm:w-auto! max-sm:pl-4", EDGE)}
            />
            {sizedColumns.map((c) => (
              <SortHeader
                key={c.key}
                label={c.header}
                width={c.width}
                align={c.align}
                spec={c.sort}
                sort={sort}
                onSort={onHeaderSort}
                resize={resizer(c.key, c.header, columns.find((k) => k.key === c.key)!.width)}
                className={clsx("z-[3]", PHONE_HIDDEN)}
              />
            ))}
            {end ? (
              <th scope="col" className={clsx(HEAD, PHONE_HIDDEN, "z-[3] py-0 pr-2 pl-1")}>
                {end}
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody ref={body} className={clsx("transition-opacity duration-[var(--dur-slow)]", pending && "opacity-55")}>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length + (lead ? 3 : 2) + (end ? 1 : 0)} className="p-0">
                {/* As wide as what's visible, not as the whole table, so it stays centered. */}
                <div className="sticky left-0 w-[100cqw]">{empty}</div>
              </td>
            </tr>
          ) : (
            rows.map((row, i) => {
              const isActive = i === current;
              const isOpen = openId === row.id;
              const isSelected = selected.has(row.id);
              const text = name.text(row);
              return (
                <RowContext.Provider key={row.id} value={{ active: isActive, announce }}>
                  <tr
                    data-row
                    data-open={isOpen ? "true" : undefined}
                    data-selected={isSelected || undefined}
                    onFocus={() => setActive(i)}
                    className={ROW}
                  >
                    <td className={clsx(CELL, PHONE_HIDDEN, "sticky left-0 z-[2] pr-0 pl-4 group-data-[open]/row:shadow-[inset_2px_0_0_var(--cta)]")}>
                      <Checkbox aria-label={`Select ${text}`} checked={isSelected} tabIndex={isActive ? 0 : -1} onCheckedChange={() => toggle(row.id)} />
                    </td>
                    {lead ? (
                      <td data-col={lead.key} style={{ left: SELECT_WIDTH }} className={clsx(CELL, DATA, PHONE_HIDDEN, "sticky z-[2] text-ink-2", lead.align === "right" && "text-right tabular-nums")}>
                        {lead.render(row)}
                      </td>
                    ) : null}
                    <td data-col="name" style={{ left: nameLeft }} className={clsx(CELL, "sticky z-[2] py-0 max-sm:left-0! max-sm:h-14 max-sm:pl-4", EDGE)}>
                      <Link
                        href={name.href(row)}
                        data-row-focus
                        tabIndex={isActive ? 0 : -1}
                        onKeyDown={(e) => {
                          // Enter follows the link; Space, which would scroll the page, previews instead.
                          if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
                          e.preventDefault();
                          onPreview(row);
                        }}
                        className="flex h-10 w-full min-w-0 items-center rounded-sm text-left outline-offset-[-2px] hover:text-cta-ink hover:underline hover:decoration-cta-line hover:underline-offset-2 max-sm:h-14 max-sm:hover:no-underline"
                      >
                        {name.render(row)}
                      </Link>
                      {/* Over the end of the name, on hover and on the keyboard's row, as in HubSpot. */}
                      <button
                        type="button"
                        aria-label={`Preview ${text}`}
                        tabIndex={isActive ? 0 : -1}
                        onClick={() => onPreview(row)}
                        className={clsx(
                          "absolute top-1/2 right-2 h-6 -translate-y-1/2 rounded-sm border border-line bg-paper px-2 text-xs font-medium text-ink-2 shadow-xs transition-opacity duration-[var(--dur-fast)] hover:bg-surface hover:text-ink focus-visible:opacity-100 max-sm:hidden",
                          isOpen ? "opacity-100" : "opacity-0 group-hover/row:opacity-100",
                        )}
                      >
                        Preview
                      </button>
                    </td>
                    {columns.map((c) => (
                      <td key={c.key} data-col={c.key} className={clsx(CELL, DATA, PHONE_HIDDEN, "group/cell text-ink-2", c.align === "right" && "text-right tabular-nums")}>
                        {c.render(row)}
                      </td>
                    ))}
                    {end ? <td aria-hidden className={clsx(CELL, PHONE_HIDDEN)} /> : null}
                  </tr>
                </RowContext.Provider>
              );
            })
          )}
        </tbody>
      </table>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}

function SortHeader({
  label,
  width,
  left,
  align,
  spec,
  sort,
  onSort,
  resize,
  className,
}: {
  label: string;
  width: number;
  /** Where a column that stays in place sits, from the table's left edge. */
  left?: number;
  align?: "left" | "right";
  spec?: { key: string; first: SortDir };
  sort: SortSpec[];
  onSort: (key: string, first: SortDir, e: React.MouseEvent) => void;
  resize?: ResizeProps;
  className?: string;
}) {
  const rank = spec ? sort.findIndex((s) => s.key === spec.key) + 1 : 0;
  const dir = rank ? sort[rank - 1]!.dir : undefined;
  return (
    <th
      scope="col"
      aria-sort={rank === 1 ? (dir === "asc" ? "ascending" : "descending") : undefined}
      data-sort-rank={rank || undefined}
      style={{ width, left }}
      className={clsx(HEAD, "group/th", align === "right" && "text-right", className)}
    >
      {spec ? (
        <button
          type="button"
          onClick={(e) => onSort(spec.key, spec.first, e)}
          title="Sort. Shift-click to sort by this too."
          className={clsx(
            "group/sort -mx-1 inline-flex h-7 items-center gap-1 rounded-sm px-1 transition-colors hover:bg-surface hover:text-ink",
            rank && "text-ink",
            align === "right" && "flex-row-reverse",
          )}
        >
          {label}
          {rank === 2 ? <span className="sr-only"> (sorted second, {dir === "asc" ? "ascending" : "descending"})</span> : null}
          <span aria-hidden className="inline-flex items-center gap-0.5 text-icon">
            {dir === "asc" ? <ArrowUp className="size-3.5" /> : dir === "desc" ? <ArrowDown className="size-3.5" /> : <ArrowUpDown className="size-3.5 opacity-0 transition-opacity group-hover/sort:opacity-100" />}
            {rank === 2 ? <span className="text-2xs font-semibold tabular-nums">2</span> : null}
          </span>
        </button>
      ) : (
        label
      )}
      {resize ? <ResizeHandle {...resize} /> : null}
    </th>
  );
}

interface ResizeProps {
  label: string;
  /** The width it shows now, a resize included. */
  width: number;
  onLive: (width: number) => void;
  onCommit: (width: number) => void;
}

const clampWidth = (width: number) => Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width)));

/**
 * A header's right edge: drag it, or use the arrow keys on it (16 pixels a press; Home and End for the
 * narrowest and widest), between 96 and 480 pixels. A drag is kept when it's let go; keys once they pause.
 */
function ResizeHandle({ label, width, onLive, onCommit }: ResizeProps) {
  const drag = useRef<{ x: number; from: number; to: number } | null>(null);
  const pending = useRef<{ width: number; timer: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const flush = () => {
    const p = pending.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    pending.current = null;
    onCommit(p.width);
  };
  useEffect(() => () => window.clearTimeout(pending.current?.timer), []);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      aria-valuenow={width}
      aria-valuemin={MIN_COLUMN_WIDTH}
      aria-valuemax={MAX_COLUMN_WIDTH}
      tabIndex={0}
      data-resizing={dragging || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, from: width, to: width };
        setDragging(true);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        d.to = clampWidth(d.from + e.clientX - d.x);
        onLive(d.to);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        setDragging(false);
        if (d && d.to !== d.from) onCommit(d.to);
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        setDragging(false);
        if (d) onLive(d.from);
      }}
      onKeyDown={(e) => {
        const next =
          e.key === "ArrowRight" ? width + RESIZE_STEP : e.key === "ArrowLeft" ? width - RESIZE_STEP : e.key === "Home" ? MIN_COLUMN_WIDTH : e.key === "End" ? MAX_COLUMN_WIDTH : null;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        const to = clampWidth(next);
        onLive(to);
        window.clearTimeout(pending.current?.timer);
        pending.current = { width: to, timer: window.setTimeout(flush, 500) };
      }}
      onBlur={flush}
      onClick={(e) => e.stopPropagation()}
      className={clsx(
        "absolute top-0 right-0 z-[1] h-full w-2 cursor-col-resize touch-none outline-none select-none",
        "after:absolute after:inset-y-1.5 after:right-0 after:w-px after:rounded-full after:bg-line-strong after:opacity-0 after:transition-opacity after:duration-[var(--dur-fast)]",
        "group-hover/th:after:opacity-100 hover:after:w-0.5 hover:after:bg-cta focus-visible:after:w-0.5 focus-visible:after:bg-cta focus-visible:after:opacity-100 data-[resizing]:after:w-0.5 data-[resizing]:after:bg-cta data-[resizing]:after:opacity-100",
      )}
    />
  );
}

/** Rows in the table's shape while the list loads: the same header and columns, the cells breathing. */
export function IndexTableSkeleton({
  lead,
  name,
  columns,
  rows = 12,
}: {
  lead?: { header: string; width: number };
  name: { header: string; width: number };
  columns: { key: string; header: string; width: number; align?: "left" | "right" }[];
  rows?: number;
}) {
  const width = SELECT_WIDTH + (lead?.width ?? 0) + name.width + columns.reduce((sum, c) => sum + c.width, 0);
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-hidden" aria-busy="true">
      <p role="status" className="sr-only">
        Loading
      </p>
      <table aria-hidden style={{ width, minWidth: "100%" }} className="table-fixed border-separate border-spacing-0">
        <thead>
          <tr>
            <th style={{ width: SELECT_WIDTH }} className={clsx(HEAD, "pr-0 pl-4")}>
              <span className="block size-4 rounded-xs border border-line-strong" />
            </th>
            {lead ? (
              <th style={{ width: lead.width }} className={HEAD}>
                {lead.header}
              </th>
            ) : null}
            <th style={{ width: name.width }} className={HEAD}>
              {name.header}
            </th>
            {columns.map((c) => (
              <th key={c.key} style={{ width: c.width }} className={clsx(HEAD, c.align === "right" && "text-right")}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, i) => (
            <tr key={i} className="[--row-bg:var(--paper)]">
              <td className={clsx(CELL, "pr-0 pl-4")}>
                <span className="block size-4 rounded-xs border border-line" />
              </td>
              {lead ? (
                <td className={CELL}>
                  <Skeleton className="h-3 w-14" />
                </td>
              ) : null}
              <td className={CELL}>
                <span className="flex items-center gap-2.5">
                  <Skeleton className="size-5" />
                  <Skeleton className={clsx("h-3", ["w-40", "w-28", "w-48", "w-32"][i % 4])} />
                </span>
              </td>
              {columns.map((c, j) => (
                <td key={c.key} className={CELL}>
                  <Skeleton className={clsx("h-3", c.align === "right" ? "ml-auto w-6" : ["w-16", "w-24", "w-20"][(i + j) % 3])} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
