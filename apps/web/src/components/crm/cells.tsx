"use client";

import { calendarDate, exactTime, formatMoney, relativeTime, type ClientStatus } from "@spector/core";
import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar, Badge, Tip } from "../ui";
import { useRow } from "./index-table";

/** An empty cell: a quiet dash, read out as "None". Muted, not faint: it is still text a person reads. */
export function EmptyCell({ children }: { children?: React.ReactNode }) {
  return children ? (
    <span className="text-muted">{children}</span>
  ) : (
    <span className="text-muted">
      <span aria-hidden>—</span>
      <span className="sr-only">None</span>
    </span>
  );
}

/** Plain text, cut short with the whole of it on hover; a dash when there's none. */
export function TextCell({ value }: { value: string | null }) {
  return value ? <span title={value}>{value}</span> : <EmptyCell />;
}

/** How many: the number, or a dash for none. */
export function CountCell({ value }: { value: number }) {
  return value ? <span>{value}</span> : <EmptyCell />;
}

/** A time as the table shows it ("2 hours ago", "Dec 4"), with the exact time on hover. */
export function TimeCell({ at, now, timeZone, empty }: { at: string | null; now: Date; timeZone: string; empty: string }) {
  if (!at) return <EmptyCell>{empty}</EmptyCell>;
  const when = new Date(at);
  return (
    <Tip label={exactTime(when, timeZone)} side="top">
      <time dateTime={at} className="cursor-default">
        {relativeTime(when, now, timeZone)}
      </time>
    </Tip>
  );
}

/** A day ("Mar 15, 2021"), with the exact time on hover. */
export function DateCell({ at, timeZone }: { at: string; timeZone: string }) {
  const when = new Date(at);
  return (
    <Tip label={exactTime(when, timeZone)} side="top">
      <time dateTime={at} className="cursor-default tabular-nums">
        {calendarDate(when, timeZone)}
      </time>
    </Tip>
  );
}

/** An email or phone number, copied in one click. The copy button shows on the cell's hover, and to the keyboard on the current row. */
export function CopyCell({ value, what }: { value: string | null; what: "email" | "phone" }) {
  if (!value) return <EmptyCell />;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <span className="truncate">{value}</span>
      <CopyCellButton value={value} what={what} />
    </span>
  );
}

/** Copy, for a value in a row: on the cell's hover, and to the keyboard on the current row. */
export function CopyCellButton({ value, what }: { value: string; what: "email" | "phone" }) {
  const { active, announce } = useRow();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      announce(`Couldn't copy the ${what}`);
      return;
    }
    setCopied(true);
    announce("Copied");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  const label = copied ? "Copied" : `Copy ${what}`;
  return (
    <Tip label={label} side="top">
      <button
        type="button"
        aria-label={`${label}: ${value}`}
        tabIndex={active ? 0 : -1}
        onClick={copy}
        className={clsx(
          "inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-icon transition-opacity duration-[var(--dur-fast)] hover:bg-surface-strong hover:text-ink focus-visible:opacity-100",
          copied ? "text-ok! opacity-100" : "opacity-0 group-hover/cell:opacity-100",
        )}
      >
        {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      </button>
    </Tip>
  );
}

const STATUS: Record<ClientStatus, { label: string; dot: string }> = {
  lead: { label: "Lead", dot: "bg-cta" },
  client: { label: "Client", dot: "bg-ok-mark" },
  former: { label: "Former", dot: "bg-faint" },
};

/** Where the client stands: a word (or `label`, such as "Individual lead"), with a dot to help the eye down the column. */
export function StatusCell({ status, label }: { status: ClientStatus; label?: string }) {
  const s = STATUS[status];
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-2">
      <span aria-hidden className={clsx("size-1.5 shrink-0 rounded-full", s.dot)} />
      <span className="truncate">{label ?? s.label}</span>
    </span>
  );
}

export const STATUS_LABELS = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [k, v.label])) as Record<ClientStatus, string>;

/** A person in a cell: face and name, or Unassigned. */
export function PersonCell({ name }: { name: string | null }) {
  if (!name) return <EmptyCell>Unassigned</EmptyCell>;
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar name={name} size="xs" />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Open matters, and how many are still in intake. */
export function MattersCell({ open, intake }: { open: number; intake: number }) {
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {intake ? <Badge tone="outline">{intake} in intake</Badge> : null}
      {open || !intake ? <span className={clsx(!open && "text-muted")}>{open}</span> : null}
    </span>
  );
}

/** What a client owes the firm, and how many of their invoices are overdue. */
export function DueCell({ cents, overdue }: { cents: number; overdue: number }) {
  if (!cents) return <EmptyCell />;
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      {overdue ? <Badge tone="danger">{overdue} overdue</Badge> : null}
      <span>{formatMoney(cents)}</span>
    </span>
  );
}

/** Why a client needs attention: an overdue invoice, overdue tasks, an email waiting on the firm. */
export function AttentionCell({
  overdueInvoices,
  overdueTasks,
  unansweredEmails,
  stalledMatters,
}: {
  overdueInvoices: number;
  overdueTasks: number;
  unansweredEmails: number;
  stalledMatters: number;
}) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {overdueInvoices ? (
        <Badge tone="danger">
          {overdueInvoices} overdue {overdueInvoices === 1 ? "invoice" : "invoices"}
        </Badge>
      ) : null}
      {overdueTasks ? (
        <Badge tone="warn">
          {overdueTasks} overdue {overdueTasks === 1 ? "task" : "tasks"}
        </Badge>
      ) : null}
      {unansweredEmails ? <Badge tone="blue">{unansweredEmails === 1 ? "Email waiting" : `${unansweredEmails} emails waiting`}</Badge> : null}
      {stalledMatters ? (
        <Badge tone="warn">
          {stalledMatters} stalled {stalledMatters === 1 ? "matter" : "matters"}
        </Badge>
      ) : null}
    </span>
  );
}
