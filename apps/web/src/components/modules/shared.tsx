import { PageBody, PageIntro } from "@/components/shell/page-body";
import {
  Badge,
  Button,
  type ButtonProps,
  Card,
  pillClasses,
  Input,
  type InputProps,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { ArrowUpRight, Check, Info, MoveHorizontal, Search, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { Person } from "./sample-data";

/*
 * Off-scale values below are geometry, not spacing: `mt-0.5` lines a 16px icon up with a 20px text line
 * (as the answer card does), `pl-9` clears the search icon (12 + 16 + 8), and `pl-1.5` matches the
 * status badge's icon inset.
 */

/**
 * Shared pieces of the shown module screens. These screens show a planned layout with sample data:
 * nothing saves, sends or navigates. Every control is inert (InertButton, InertInput).
 */

export const PREVIEW_TEXT =
  "Preview: this screen shows the planned layout with sample data. It doesn't work yet.";
export const NOT_BUILT = "Not built yet";

/** The banner's id: every inert control points at it, so a screen reader hears that this is a preview. */
export const PREVIEW_NOTE_ID = "preview-note";

/** The screen's frame: the shared inner-page container (PageBody) with the Preview banner first. */
export function ModuleScreen({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <PageBody className={className}>
      <PreviewBanner />
      {children}
    </PageBody>
  );
}

/**
 * The note every shown screen carries: one quiet line, an icon and caption text, no box. It sits 16px
 * above the page intro (`-mb-2` takes 8px off the page's 24px section gap).
 */
export function PreviewBanner() {
  return (
    <div
      role="note"
      id={PREVIEW_NOTE_ID}
      className="-mb-2 flex items-start gap-2 text-xs text-muted"
    >
      <Info aria-hidden className="size-4 shrink-0" />
      <p>{PREVIEW_TEXT}</p>
    </div>
  );
}

/**
 * The screen's first row: its one-line purpose and its one primary action. The frame's header already
 * carries the title (the page's only h1), so it is not repeated here.
 */
export function PageHeader({
  purpose,
  action,
  icon: Icon,
}: {
  purpose: string;
  action: string;
  icon: LucideIcon;
}) {
  return (
    <PageIntro
      description={purpose}
      action={
        <InertButton variant="primary">
          <Icon aria-hidden />
          {action}
        </InertButton>
      }
    />
  );
}

/**
 * Filter or view pills, one selected: the shared pill (ui/chip), inert. The selected one has a check,
 * a blue border and medium weight, so it is never told by colour alone.
 */
export function PillGroup({
  label,
  options,
  selected,
}: {
  label: string;
  options: readonly string[];
  selected: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o === selected;
        return (
          <InertButton key={o} aria-pressed={on} className={pillClasses({ selected: on })}>
            {on ? <Check aria-hidden className="size-3.5" strokeWidth={2.25} /> : null}
            {o}
          </InertButton>
        );
      })}
    </div>
  );
}

/**
 * A button that looks real and does nothing: type="button", aria-disabled, a "Not built yet" title, and
 * described by the Preview banner, so focusing it says the screen is a preview. It stays focusable. The
 * base button fades and blocks pointer events when aria-disabled; here it keeps its full look, hover and
 * title, because the screen shows how the finished control will look. The one approach for inert controls.
 */
export function InertButton({
  className,
  variant = "secondary",
  ...props
}: Omit<ButtonProps, "type" | "onClick" | "asChild">) {
  return (
    <Button
      {...props}
      variant={variant}
      type="button"
      aria-disabled="true"
      aria-describedby={PREVIEW_NOTE_ID}
      title={NOT_BUILT}
      className={cn(
        "aria-disabled:pointer-events-auto aria-disabled:cursor-default aria-disabled:opacity-100",
        className,
      )}
    />
  );
}

/** A read-only text field. Give it a label or an aria-label. */
export function InertInput(props: Omit<InputProps, "readOnly" | "onChange">) {
  return <Input {...props} readOnly aria-describedby={PREVIEW_NOTE_ID} title={NOT_BUILT} />;
}

/** A search field with its icon; read-only. */
export function SearchField({
  label,
  placeholder,
  className,
}: {
  label: string;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
      />
      <InertInput aria-label={label} placeholder={placeholder} className="pl-9" />
    </div>
  );
}

/** A flat surface with a heading row (h2) and optional controls on the right. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <Card className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-6 sm:py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-semibold">{title}</h2>
          {description ? <p className="text-xs text-muted">{description}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      <div className={cn("p-4 sm:p-6", bodyClassName)}>{children}</div>
    </Card>
  );
}

export type Tone = "neutral" | "progress" | "good" | "attention" | "problem";

const TONES: Record<Tone, string> = {
  neutral: "bg-status-unchecked-bg text-status-unchecked-fg",
  progress: "border border-line bg-card text-ink",
  good: "bg-status-verified-bg text-status-verified-fg",
  attention: "bg-status-review-bg text-status-review-fg",
  problem: "bg-status-problem-bg text-status-problem-fg",
};

/** A status: always a word and an icon, never colour alone. */
export function StatusTag({
  tone,
  icon: Icon,
  label,
  className,
}: {
  tone: Tone;
  icon: LucideIcon;
  label: string;
  className?: string;
}) {
  return (
    <Badge className={cn("pl-1.5", TONES[tone], className)} data-tone={tone}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.25} />
      {label}
    </Badge>
  );
}

/** A person's initials in a quiet circle; the name is read from the text beside it. */
export function Avatar({ person, className }: { person: Person; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-surface text-xs font-medium text-muted",
        className,
      )}
    >
      {person.initials}
    </span>
  );
}

export type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string };

/**
 * A plain table: hairline rows, header in muted small text. It scrolls sideways inside its own
 * container when the screen is narrower than `minWidth`, so the page itself never does.
 */
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  minWidth = "min-w-[640px]",
  stickyFirst = false,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string;
  /** A Tailwind min-width class: the table's natural width before it scrolls (geometry). */
  minWidth?: string;
  /**
   * For a wide table: the first column stays in view while the rest scrolls, the right edge fades
   * while more is hidden there, and a line says it scrolls when the frame is narrower than the table.
   */
  stickyFirst?: boolean;
}) {
  const sticky = stickyFirst
    ? "first:sticky first:left-0 first:z-10 first:bg-card first:shadow-[inset_-1px_0_0_var(--line-strong)]"
    : "";
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {stickyFirst ? (
        <p data-scroll-hint="" className="flex items-center gap-1 text-xs text-muted @5xl:hidden">
          <MoveHorizontal aria-hidden className="size-3.5" />
          Scroll sideways to see every column.
        </p>
      ) : null}
      <div
        className={cn("-mx-4 overflow-x-auto sm:-mx-6", stickyFirst && "scroll-fade-x")}
        role="region"
        aria-label={caption}
        tabIndex={0}
      >
        <table className={cn("w-full border-collapse text-left text-sm", minWidth)}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-line">
              {columns.map((c) => (
                <th
                  key={c.header}
                  scope="col"
                  className={cn(
                    "px-4 py-2 text-xs font-medium text-muted sm:first:pl-6 sm:last:pr-6",
                    sticky,
                    c.className,
                  )}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={rowKey(row, i)} className="border-b border-line last:border-b-0">
                {columns.map((c) => (
                  <td
                    key={c.header}
                    className={cn(
                      "px-4 py-3 align-top sm:first:pl-6 sm:last:pr-6",
                      sticky,
                      c.className,
                    )}
                  >
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One row of a list: hairline below, an optional leading element, main text, and something on the right. */
export function ListRow({
  lead,
  title,
  detail,
  trail,
  selected = false,
  className,
}: {
  lead?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  trail?: ReactNode;
  selected?: boolean;
  className?: string;
}) {
  return (
    <li
      aria-current={selected ? "true" : undefined}
      className={cn(
        "flex items-start gap-3 border-b border-line py-3 last:border-b-0",
        selected && "-mx-2 rounded-md bg-surface px-2",
        className,
      )}
    >
      {lead}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="min-w-0 text-sm font-medium">{title}</div>
        {detail ? <div className="min-w-0 text-xs text-muted">{detail}</div> : null}
      </div>
      {trail ? <div className="flex shrink-0 items-center gap-2">{trail}</div> : null}
    </li>
  );
}

/** A board column: a heading with its count, then its cards. */
export function BoardColumn({
  title,
  count,
  icon: Icon,
  children,
}: {
  title: string;
  count: number;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={`${title}, ${count}`}
      className="flex min-w-0 flex-col gap-2 rounded-md bg-surface p-3"
    >
      <h3 className="flex items-center gap-2 px-1 text-sm font-medium">
        <Icon aria-hidden className="size-4 text-muted" />
        {title}
        <span className="text-muted tabular-nums">{count}</span>
      </h3>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}

/** A list with nothing in it yet: one line of what will be here, and its one action when a real one exists. */
export function EmptyState({ line, action }: { line: string; action?: ReactNode }) {
  return (
    <div data-empty-state="" className="flex flex-col items-start gap-4">
      <p className="text-sm text-muted">{line}</p>
      {action}
    </div>
  );
}

/** Label and value pairs, stacked on a phone and side by side when there is room. */
export function Facts({
  items,
  className,
}: {
  items: { label: string; value: ReactNode }[];
  className?: string;
}) {
  return (
    <dl className={cn("flex flex-col gap-3", className)}>
      {items.map((f) => (
        <div key={f.label} className="flex flex-col gap-1">
          <dt className="text-xs text-muted">{f.label}</dt>
          <dd className="text-sm">{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A source marker: the passage a cell or answer came from. Inert in the preview. */
export function SourceMarker({
  label,
  className,
  ...props
}: { label: string } & ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs text-cta-ink underline-offset-4",
        className,
      )}
      title={NOT_BUILT}
      {...props}
    >
      <ArrowUpRight aria-hidden className="size-3.5" />
      <span>
        <span className="sr-only">Source: </span>
        {label}
      </span>
    </span>
  );
}
