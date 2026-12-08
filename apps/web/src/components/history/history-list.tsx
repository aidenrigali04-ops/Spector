"use client";

import { DeleteCheck } from "@/components/history/delete-check";
import { PageBody, PageIntro } from "@/components/shell/page-body";
import { NewCheckLink } from "@/components/shell/page-frame";
import { Card, FOCUS_RING, Button, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { countsLine, type CheckRecord } from "@/lib/check-record";
import { filedToLine } from "@/lib/check-filing";
import { fetchChecks, LOAD_FAILED_COPY } from "@/lib/use-recent-checks";
import { CHECKS_OFF_COPY } from "@/lib/check-session";
import { CHECK_STATE_WORDS, MODE_LABELS, type CheckState } from "@spector/core";
import {
  CircleCheck,
  CircleDashed,
  CircleStop,
  LoaderCircle,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type Ref } from "react";

export const HISTORY_LIMIT = 50;
export const DEFAULT_RETENTION_DAYS = 30;

/** "Kept on this computer for 30 days. The latest 50 checks." */
export const historyLine = (days: number) =>
  `Kept on this computer for ${days} ${days === 1 ? "day" : "days"}. The latest ${HISTORY_LIMIT} checks.`;

/** Each state's icon: the word always goes with it, never the icon alone. */
const STATE_ICONS: Record<CheckState, LucideIcon> = {
  running: LoaderCircle,
  finished: CircleCheck,
  stopped: CircleStop,
  not_finished: CircleDashed,
};

/** "Dec 6, 2026, 2:14 PM", local time. */
export function historyTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** What a row says about its citations: "In progress" while running, else the counts (may be empty). */
function rowCounts(check: CheckRecord): string {
  if (check.state === "running") return "In progress";
  return check.counts ? countsLine(check.counts, check.state) : "";
}

const newestFirst = (a: CheckRecord, b: CheckRecord) =>
  Date.parse(b.startedAt) - Date.parse(a.startedAt);

/**
 * The checks this computer's store keeps, newest first: one list, each row a link to the check. Rows
 * wrap rather than scroll sideways on a phone.
 */
export function HistoryList({
  checks,
  checksOn,
  ready = true,
  failed = false,
  onRetry,
  retentionDays = DEFAULT_RETENTION_DAYS,
  onDeleted,
}: {
  checks: CheckRecord[];
  checksOn: boolean;
  ready?: boolean;
  /** The list couldn't be loaded: say so, with Try again; never the empty state. */
  failed?: boolean;
  onRetry?: () => void;
  /** How many days a finished check is kept (the server's `retentionDays`). */
  retentionDays?: number;
  /** A check was deleted: drop its row. */
  onDeleted?: (id: string) => void;
}) {
  const sorted = [...checks].sort(newestFirst);
  // After a delete, focus goes to the row that took its place (else the one before it), or to the empty state.
  const list = useRef<HTMLUListElement>(null);
  const empty = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<{ id: string | null } | null>(null);
  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending) return;
    focusAfter.current = null;
    const row =
      pending.id === null
        ? null
        : [...(list.current?.querySelectorAll<HTMLElement>("a[href]") ?? [])].find(
            (a) => a.getAttribute("href") === `/checks/${encodeURIComponent(pending.id!)}`,
          );
    (row ?? empty.current)?.focus();
  }, [checks]);
  function deleted(id: string) {
    const at = sorted.findIndex((c) => c.id === id);
    focusAfter.current = { id: (sorted[at + 1] ?? sorted[at - 1])?.id ?? null };
    onDeleted?.(id);
  }

  return (
    <PageBody>
      {!checksOn ? (
        <p className="text-base">{CHECKS_OFF_COPY}</p>
      ) : !ready ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <p className="text-sm text-muted">Loading checks</p>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : failed ? (
        <div role="alert" className="flex flex-col items-start gap-4">
          <p className="text-base">{LOAD_FAILED_COPY}</p>
          <Button variant="secondary" size="lg" className="px-4 text-sm" onClick={onRetry}>
            <RotateCcw aria-hidden />
            Try again
          </Button>
        </div>
      ) : checks.length === 0 ? (
        <div ref={empty} tabIndex={-1} className="flex flex-col items-start gap-4 outline-none">
          <p className="text-base">Checks you run appear here.</p>
          <NewCheckLink />
        </div>
      ) : (
        <>
          <PageIntro description={historyLine(retentionDays)} action={<NewCheckLink />} />
          {/* The same card and row padding as the tables on the other pages (16px, 24px from 640px; 12px tall). */}
          <CheckRows checks={sorted} listRef={list} onDeleted={onDeleted ? deleted : undefined} />
        </>
      )}
    </PageBody>
  );
}

/**
 * Checks as rows in a card, in the order given: each row a link to its check (its name; its state, mode,
 * time and counts; and, filed, "Filed to <matter>"), with a quiet Delete on the viewer's own settled checks
 * when `onDeleted` is given. History and a matter's "Checks" section share it. Rows wrap rather than scroll
 * sideways on a phone.
 */
export function CheckRows({
  checks,
  onDeleted,
  showMatter = true,
  listRef,
}: {
  checks: CheckRecord[];
  /** A check was deleted: the owner drops its row. Without it, no Delete is offered. */
  onDeleted?: (id: string) => void;
  /** Say which matter each filed check is on. Off on a matter's own page. Default true. */
  showMatter?: boolean;
  listRef?: Ref<HTMLUListElement>;
}) {
  return (
    // The same card and row padding as the tables on the other pages (16px, 24px from 640px; 12px tall).
    <Card className="overflow-hidden">
      <ul ref={listRef} className="flex flex-col">
        {checks.map((check) => {
          const Icon = STATE_ICONS[check.state];
          const counts = rowCounts(check);
          return (
            <li key={check.id} className="flex items-stretch border-b border-line last:border-b-0">
              <Link
                href={`/checks/${encodeURIComponent(check.id)}`}
                className={cn(
                  "flex min-h-11 min-w-0 flex-1 flex-col gap-1 px-4 py-3 transition-colors hover:bg-surface sm:px-6",
                  FOCUS_RING,
                  "focus-visible:outline-offset-[-2px]",
                )}
              >
                <span className="min-w-0 text-sm font-medium break-words">
                  {check.documentName}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                  <span className="inline-flex items-center gap-1 text-ink">
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    {CHECK_STATE_WORDS[check.state]}
                  </span>
                  <span aria-hidden>·</span>
                  <span>{MODE_LABELS[check.mode]}</span>
                  <span aria-hidden>·</span>
                  <span>{historyTime(check.startedAt)}</span>
                  {counts ? (
                    <>
                      <span aria-hidden>·</span>
                      <span className="min-w-0 break-words">{counts}</span>
                    </>
                  ) : null}
                </span>
                {showMatter && check.matter ? (
                  <span className="min-w-0 text-xs break-words text-muted">
                    {filedToLine(check.matter.name)}
                  </span>
                ) : null}
              </Link>
              {/* A running check must be stopped first, and only the person who ran a check may delete it: the server would refuse either. */}
              {check.state !== "running" && check.mine === true && onDeleted ? (
                <div className="flex items-center pr-2 sm:pr-4">
                  <DeleteCheck checkId={check.id} name={check.documentName} onDeleted={onDeleted} />
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** The History screen's body: the latest checks from `GET /api/checks?limit=50`, or why they couldn't load. */
export function HistoryScreen({
  checksOn,
  retentionDays,
}: {
  checksOn: boolean;
  retentionDays?: number;
}) {
  const [state, setState] = useState<{ checks: CheckRecord[]; ready: boolean; failed: boolean }>({
    checks: [],
    ready: false,
    failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!checksOn) return;
    const controller = new AbortController();
    fetchChecks(HISTORY_LIMIT, controller.signal)
      .then((checks) =>
        setState(
          checks
            ? { checks, ready: true, failed: false }
            : { checks: [], ready: true, failed: true },
        ),
      )
      .catch(() => {
        if (!controller.signal.aborted) setState({ checks: [], ready: true, failed: true });
      });
    return () => controller.abort();
  }, [checksOn, attempt]);
  const retry = () => {
    setState({ checks: [], ready: false, failed: false });
    setAttempt((n) => n + 1);
  };
  const remove = (id: string) =>
    setState((s) => ({ ...s, checks: s.checks.filter((c) => c.id !== id) }));
  return (
    <HistoryList
      checks={state.checks}
      checksOn={checksOn}
      ready={state.ready}
      failed={state.failed}
      onRetry={retry}
      retentionDays={retentionDays}
      onDeleted={remove}
    />
  );
}
