"use client";

import { clsx } from "clsx";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { Button, floating, menuItem } from "../ui";
import { opensElsewhere } from "./record-index";

/** The pages to offer: all of them when few, else the first, the last, and the ones around this one. */
function pagesAround(page: number, count: number): (number | "gap")[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const near = [page - 1, page, page + 1].filter((p) => p > 1 && p < count);
  const list: (number | "gap")[] = [1];
  if (near[0]! > 2) list.push("gap");
  list.push(...near);
  if (near.at(-1)! < count - 1) list.push("gap");
  list.push(count);
  return list;
}

const step =
  "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-1.5 text-sm tabular-nums transition-colors duration-[var(--dur-fast)] [&>svg]:size-4";

/** Previous, the page numbers, Next. Each is a link, so a page can be opened in a new tab or shared. */
export function Pagination({ page, pageCount, hrefFor, onPage }: { page: number; pageCount: number; hrefFor: (page: number) => string; onPage: (page: number) => void }) {
  if (pageCount <= 1) return null;
  const go = (p: number) => (e: React.MouseEvent) => {
    if (opensElsewhere(e)) return;
    e.preventDefault();
    onPage(p);
  };
  const edge = (p: number, label: string, icon: React.ReactNode, disabled: boolean) =>
    disabled ? (
      <button type="button" disabled aria-label={label} className={clsx(step, "text-faint")}>
        {icon}
      </button>
    ) : (
      <Link href={hrefFor(p)} prefetch={false} scroll={false} aria-label={label} onClick={go(p)} className={clsx(step, "text-icon hover:bg-surface hover:text-ink")}>
        {icon}
      </Link>
    );

  return (
    <nav aria-label="Pages" className="flex items-center gap-0.5">
      {edge(page - 1, "Previous page", <ChevronLeft aria-hidden />, page <= 1)}
      {pagesAround(page, pageCount).map((p, i) =>
        p === "gap" ? (
          <span key={`gap-${i}`} aria-hidden className={clsx(step, "text-faint")}>
            …
          </span>
        ) : (
          <Link
            key={p}
            href={hrefFor(p)}
            prefetch={false}
            scroll={false}
            aria-label={`Page ${p}`}
            aria-current={p === page ? "page" : undefined}
            onClick={go(p)}
            className={clsx(step, p === page ? "bg-cta-soft font-medium text-cta-ink" : "text-ink-2 hover:bg-surface hover:text-ink")}
          >
            {p}
          </Link>
        ),
      )}
      {edge(page + 1, "Next page", <ChevronRight aria-hidden />, page >= pageCount)}
    </nav>
  );
}

/** How many rows a page shows. */
export function PageSizeMenu<S extends number>({ value, sizes, onChange }: { value: S; sizes: readonly S[]; onChange: (size: S) => void }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-sm text-ink-2 transition-colors hover:bg-surface hover:text-ink data-[state=open]:bg-surface [&>svg]:size-3.5">
        {value} per page
        <ChevronDown aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" align="end" sideOffset={4} className={clsx(floating, "min-w-40")}>
          <DropdownMenu.RadioGroup value={String(value)} onValueChange={(v) => onChange(Number(v) as S)}>
            {sizes.map((size) => (
              <DropdownMenu.RadioItem key={size} value={String(size)} className={clsx(menuItem, "relative pl-8")}>
                <span className="absolute left-2 flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-4 text-cta" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {size} per page
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/**
 * Under an index's table: which rows are showing out of how many, how many are selected, the pages
 * and the page size. The range follows the rows on screen; the size menu shows a new choice at once.
 */
export function IndexFooter<S extends number>({
  total,
  page,
  pageSize,
  sizes,
  chosenSize,
  selected,
  onClearSelection,
  hrefFor,
  onPage,
  onPageSize,
}: {
  total: number;
  page: number;
  /** The size the rows on screen were read with. */
  pageSize: S;
  sizes: readonly S[];
  /** The size just asked for, which may still be loading. */
  chosenSize: S;
  selected: number;
  onClearSelection: () => void;
  hrefFor: (page: number) => string;
  onPage: (page: number) => void;
  onPageSize: (size: S) => void;
}) {
  if (total === 0) return null;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <footer className="flex h-11 shrink-0 items-center gap-3 border-t border-line px-4 md:px-6">
      <p aria-live="polite" className="text-sm text-muted tabular-nums">
        {from.toLocaleString("en-US")}–{to.toLocaleString("en-US")} of {total.toLocaleString("en-US")}
      </p>
      {selected ? (
        <p className="flex items-center gap-2 text-sm text-ink">
          <span className="font-medium">{selected} selected</span>
          <Button variant="link" size="sm" onClick={onClearSelection}>
            Clear selection
          </Button>
        </p>
      ) : null}
      <div className="ml-auto flex items-center gap-3">
        <Pagination page={page} pageCount={pageCount} hrefFor={hrefFor} onPage={onPage} />
        <PageSizeMenu value={chosenSize} sizes={sizes} onChange={onPageSize} />
      </div>
    </footer>
  );
}
