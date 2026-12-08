"use client";

import {
  colsFor,
  DEFAULT_CARD_FIELDS,
  defaultColumns,
  MATTER_CARD_FIELDS,
  MAX_CARD_FIELDS,
  shownColumns,
  type ColumnSpec,
  type MatterCardField,
  type TableColumn,
  type TableColumns,
} from "@spector/core";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Check, Columns3, GripVertical, LayoutList, Lock, Search, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Dialog, DialogClose, floating, IconButton, Input, menuItem, menuLabel, menuSeparator, Tip } from "../ui";
import type { IndexColumn } from "./index-table";

/*
 * What an index shows, as HubSpot's Edit columns and its board's card settings: a table's columns,
 * chosen, ordered and resized, and a board card's fields. Both live in the address, so a view keeps them.
 */

/* ─────────────── Edit columns in Actions: the page's menu, the table's dialog ─────────────── */

interface IndexEditor {
  label: string;
  open: () => void;
}

let editor: IndexEditor | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The table on screen offers its Edit columns to the page's Actions, which sits outside the index's state. */
function useIndexEditor(label: string, open: () => void) {
  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });
  useEffect(() => {
    const mine: IndexEditor = { label, open: () => latest.current() };
    editor = mine;
    listeners.forEach((l) => l());
    return () => {
      if (editor !== mine) return;
      editor = null;
      listeners.forEach((l) => l());
    };
  }, [label]);
}

/** What Actions can edit on this page, if a table is showing. */
export function useCurrentIndexEditor(): IndexEditor | null {
  return useSyncExternalStore(
    subscribe,
    () => editor,
    () => null,
  );
}

/* ─────────────────────────────── a table's columns ─────────────────────────────── */

/**
 * A table's columns as its address says: the fixed ones' widths, the chosen ones in order, each with
 * how it shows a row, and what changes them (a resize, Edit columns). Changes go back as the address's
 * columns, null when they're the view's defaults.
 */
export function useTableColumns<R>({
  table,
  view,
  cols,
  cells,
  onChange,
}: {
  table: TableColumns;
  /** The built-in view on screen: Needs attention shows why. */
  view?: string;
  cols: ColumnSpec[] | null;
  /** How each column shows a row, and how it sorts, by key. */
  cells: Record<string, Pick<IndexColumn<R>, "render" | "sort">>;
  onChange: (cols: ColumnSpec[] | null) => void;
}) {
  const shown = shownColumns(table, cols, view);
  const widthOf = (key: string) => shown.find((c) => c.key === key)?.width ?? 160;
  const columns: IndexColumn<R>[] = shown.flatMap((c) => {
    const cell = cells[c.key];
    return c.fixed || !cell ? [] : [{ key: c.key, header: c.label, width: c.width, align: c.align, ...cell }];
  });
  const resize = (key: string, width: number) => onChange(colsFor(table, shown.map((c) => (c.key === key ? { key, width } : c)), view));
  const apply = (keys: string[], widths: Record<string, number>) => {
    const fixed = shown.filter((c) => c.fixed).map((c) => ({ key: c.key, width: widths[c.key] ?? defaultWidth(table, c.key) }));
    onChange(colsFor(table, [...fixed, ...keys.map((key) => ({ key, width: widths[key] ?? defaultWidth(table, key) }))], view));
  };
  return {
    columns,
    widthOf,
    resize,
    /** The header's last cell: Edit columns, which Actions opens too. */
    editor: <EditColumns table={table} view={view} shown={shown} onApply={apply} />,
  };
}

const defaultWidth = (table: TableColumns, key: string) => table.columns.find((c) => c.key === key)?.width ?? 160;

function EditColumns({
  table,
  view,
  shown,
  onApply,
}: {
  table: TableColumns;
  view?: string;
  shown: TableColumn[];
  onApply: (keys: string[], widths: Record<string, number>) => void;
}) {
  const [open, setOpen] = useState(false);
  useIndexEditor("Edit columns", () => setOpen(true));
  return (
    <>
      <IconButton label="Edit columns" size="sm" onClick={() => setOpen(true)}>
        <Columns3 aria-hidden className="size-4" />
      </IconButton>
      {/* Mounted while open: each opening starts from the columns on screen. */}
      {open ? (
        <EditColumnsDialog
          table={table}
          view={view}
          shown={shown}
          onClose={() => setOpen(false)}
          onApply={(keys, widths) => {
            setOpen(false);
            onApply(keys, widths);
          }}
        />
      ) : null}
    </>
  );
}

/** Properties to the left, found by typing; the table's columns to the right, in order, the fixed ones first. */
function EditColumnsDialog({
  table,
  view,
  shown,
  onClose,
  onApply,
}: {
  table: TableColumns;
  view?: string;
  shown: TableColumn[];
  onClose: () => void;
  onApply: (keys: string[], widths: Record<string, number>) => void;
}) {
  const fixed = table.columns.filter((c) => c.fixed);
  const [keys, setKeys] = useState(() => shown.filter((c) => !c.fixed).map((c) => c.key));
  /** The widths the columns keep; Reset to default lets them go too. */
  const [widths, setWidths] = useState<Record<string, number>>(() => Object.fromEntries(shown.map((c) => [c.key, c.width])));
  const [search, setSearch] = useState("");
  const [dragged, setDragged] = useState<string | null>(null);

  const label = (key: string) => table.columns.find((c) => c.key === key)?.label ?? key;
  const needle = search.trim().toLocaleLowerCase();
  const properties = table.columns
    .filter((c) => !c.fixed && c.label.toLocaleLowerCase().includes(needle))
    .toSorted((a, b) => a.label.localeCompare(b.label));
  const move = (key: string, by: -1 | 1) =>
    setKeys((list) => {
      const from = list.indexOf(key);
      const to = from + by;
      if (from < 0 || to < 0 || to >= list.length) return list;
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Edit columns"
      width={720}
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto"
            onClick={() => {
              setKeys([...defaultColumns(table, view)]);
              setWidths({});
            }}
          >
            Reset to default
          </Button>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" onClick={() => onApply(keys, widths)}>
            Apply
          </Button>
        </>
      }
    >
      <div className="grid min-h-0 grid-cols-1 gap-5 sm:grid-cols-2">
        <section aria-label="Properties" className="flex min-w-0 flex-col">
          <Input
            type="search"
            aria-label="Search properties"
            placeholder="Search properties"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leading={<Search aria-hidden className="size-4" />}
          />
          <div className="scroll-quiet mt-2 h-[min(22rem,50vh)] overflow-y-auto">
            {properties.map((c) => {
              const on = keys.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => setKeys((list) => (on ? list.filter((k) => k !== c.key) : [...list, c.key]))}
                  className="group/check flex h-8 w-full items-center gap-2.5 rounded-sm px-2 text-left text-sm text-ink hover:bg-surface"
                >
                  <span
                    aria-hidden
                    className={clsx(
                      "flex size-4 shrink-0 items-center justify-center rounded-xs border shadow-xs transition-colors duration-[var(--dur-fast)]",
                      on ? "border-cta bg-cta text-white" : "border-line-strong bg-paper group-hover/check:border-[#b9c0cb]",
                    )}
                  >
                    {on ? <Check className="size-3" strokeWidth={3} /> : null}
                  </span>
                  <span className="truncate">{c.label}</span>
                </button>
              );
            })}
            {properties.length === 0 ? <p className="px-2 py-6 text-center text-sm text-muted">No properties match “{search.trim()}”</p> : null}
          </div>
        </section>
        <section aria-labelledby="edit-columns-chosen" className="flex min-w-0 flex-col">
          <h3 id="edit-columns-chosen" className="flex h-9 items-center text-sm font-medium text-ink">
            Columns <span className="ml-1.5 text-muted tabular-nums">{fixed.length + keys.length}</span>
          </h3>
          <ul aria-label="Columns" className="scroll-quiet mt-2 h-[min(22rem,50vh)] overflow-y-auto">
            {fixed.map((c) => (
              <li key={c.key} className="flex h-9 items-center gap-2 rounded-sm px-2 text-sm text-muted">
                <Tip label="Always first">
                  <Lock aria-hidden className="size-3.5 shrink-0 text-icon" />
                </Tip>
                {c.label}
              </li>
            ))}
            {keys.map((key, i) => (
              <li
                key={key}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", key);
                  setDragged(key);
                }}
                onDragOver={(e) => {
                  if (!dragged || dragged === key) return;
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  const after = e.clientY > box.top + box.height / 2;
                  setKeys((list) => {
                    const without = list.filter((k) => k !== dragged);
                    const at = without.indexOf(key) + (after ? 1 : 0);
                    const next = [...without.slice(0, at), dragged, ...without.slice(at)];
                    return next.join() === list.join() ? list : next;
                  });
                }}
                onDrop={(e) => e.preventDefault()}
                onDragEnd={() => setDragged(null)}
                className={clsx(
                  "group/col flex h-9 cursor-grab items-center gap-2 rounded-sm border border-transparent px-2 text-sm text-ink hover:border-line hover:bg-surface active:cursor-grabbing",
                  dragged === key && "opacity-50",
                )}
              >
                <GripVertical aria-hidden className="size-3.5 shrink-0 text-icon" />
                <span className="min-w-0 flex-1 truncate">{label(key)}</span>
                <span className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/col:opacity-100 group-hover/col:opacity-100 [@media(hover:none)]:opacity-100">
                  <IconButton label={`Move ${label(key)} up`} size="xs" disabled={i === 0} onClick={() => move(key, -1)}>
                    <ArrowUp aria-hidden className="size-3.5" />
                  </IconButton>
                  <IconButton label={`Move ${label(key)} down`} size="xs" disabled={i === keys.length - 1} onClick={() => move(key, 1)}>
                    <ArrowDown aria-hidden className="size-3.5" />
                  </IconButton>
                  <IconButton label={`Remove ${label(key)}`} size="xs" onClick={() => setKeys((list) => list.filter((k) => k !== key))}>
                    <X aria-hidden className="size-3.5" />
                  </IconButton>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Dialog>
  );
}

/* ─────────────────────────────── a board card's fields ─────────────────────────────── */

export const CARD_FIELD_LABELS: Record<MatterCardField, string> = {
  client: "Client",
  lead: "Lead attorney",
  practice: "Practice area",
  next_task: "Next task",
  conflicts: "Conflicts",
  engagement: "Engagement",
  jurisdiction: "Jurisdiction",
  opened: "Opened",
};

/** Card fields, beside the board's pipeline: up to four, checked on and off in place, and Reset to default. */
export function CardFields({ card, onChange }: { card: MatterCardField[] | null; onChange: (card: MatterCardField[] | null) => void }) {
  const chosen = card ?? DEFAULT_CARD_FIELDS;
  const full = chosen.length >= MAX_CARD_FIELDS;
  const set = (field: MatterCardField, on: boolean) => {
    const next = MATTER_CARD_FIELDS.filter((f) => (f === field ? on : chosen.includes(f)));
    onChange(next.join() === DEFAULT_CARD_FIELDS.join() ? null : next);
  };
  const itemClass = clsx(menuItem, "relative pr-2 pl-8");
  return (
    <DropdownMenu.Root>
      {/* Where the index is narrow (beside the preview), just its icon: the pipeline and the layout keep their row. */}
      <Tip label="Card fields">
        <DropdownMenu.Trigger asChild>
          <Button variant="ghost" size="sm" aria-label="Card fields" className="data-[state=open]:bg-surface">
            <LayoutList aria-hidden className="size-4" />
            <span className="hidden @min-[960px]/index:inline">Card fields</span>
          </Button>
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} collisionPadding={8} className={clsx(floating, "w-60")}>
          <DropdownMenu.Label className={menuLabel}>On each card, up to {MAX_CARD_FIELDS}</DropdownMenu.Label>
          {MATTER_CARD_FIELDS.map((f) => {
            const on = chosen.includes(f);
            return (
              <DropdownMenu.CheckboxItem
                key={f}
                checked={on}
                disabled={full && !on}
                onCheckedChange={(checked) => set(f, checked)}
                onSelect={(e) => e.preventDefault()}
                className={itemClass}
              >
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {CARD_FIELD_LABELS[f]}
              </DropdownMenu.CheckboxItem>
            );
          })}
          {full ? <p className="px-2 pt-1 pb-1.5 text-xs text-muted">Uncheck one to choose another.</p> : null}
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item
            disabled={card === null}
            onSelect={(e) => {
              e.preventDefault();
              onChange(null);
            }}
            className={clsx(menuItem, "pl-8")}
          >
            Reset to default
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
