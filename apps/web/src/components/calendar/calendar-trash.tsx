"use client";

import { eventWhen, exactTime, yearDate } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { restoreEvent } from "@/app/(paper)/(app)/calendar/actions";
import { ProductLogo } from "@/components/brand/logos";
import { useShell } from "@/components/shell/shell-context";
import { TopBarCrumbs } from "@/components/shell/top-bar-crumbs";
import { Button, EmptyState, Skeleton, TBody, TD, TH, THead, Table } from "@/components/ui";
import type { TrashEvent } from "@/server/calendar/event";
import { KIND } from "./kinds";
import { useCalendarPrefs } from "./prefs";

/*
 * Calendar's trash (M2, Slice 2), as Docs' is: your events deleted in the last 30 days, when each was, when it was
 * deleted, the day it goes for good, and Restore. A restored event leaves the list at once and the keyboard moves
 * to the next Restore.
 */

const KEEP_DAYS = 30;

/** "Calendar / Trash" in the top bar. */
export const CalendarTrashCrumbs = () => <CalendarCrumbs here="Trash" />;

/** "Calendar / Search" in the top bar: a page of Calendar's own. */
export function CalendarCrumbs({ here }: { here: string }) {
  return (
    <TopBarCrumbs>
      <li className="shrink-0">
        <Link href="/calendar" className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
          <ProductLogo product="calendar" size={16} />
          Calendar
        </Link>
      </li>
      <li aria-hidden className="text-muted">
        /
      </li>
      <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
        {here}
      </li>
    </TopBarCrumbs>
  );
}

export function CalendarTrash({ events, now, timeZone }: { events: TrashEvent[]; now: string; timeZone: string }) {
  const { clock } = useCalendarPrefs();
  const router = useRouter();
  const { notify } = useShell();
  const table = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restored, setRestored] = useState<ReadonlySet<string>>(new Set());
  // A fresh read of the trash is the truth: what was restored is gone from it.
  const [read, setRead] = useState(events);
  if (events !== read) {
    setRead(events);
    setRestored(new Set());
  }
  const shown = events.filter((e) => !restored.has(e.id));
  const today = new Date(now);

  if (!shown.length) {
    return <EmptyState title="The trash is empty">Events you delete stay here for 30 days, ready to restore.</EmptyState>;
  }

  const bring = async (event: TrashEvent, button: HTMLButtonElement) => {
    if (busy) return;
    // The row is going: the keyboard moves to the next row's Restore, or the one before.
    const buttons = [...(table.current?.querySelectorAll<HTMLButtonElement>("[data-restore]") ?? [])];
    const at = buttons.indexOf(button);
    const next = buttons[at + 1] ?? buttons[at - 1] ?? null;
    setBusy(event.id);
    const result = await restoreEvent(event.id).catch(() => ({ ok: false as const, message: "Couldn't restore the event. Try again." }));
    setBusy(null);
    if (!result.ok) {
      notify(result.message, { tone: "danger" });
      return;
    }
    setRestored((all) => new Set(all).add(event.id));
    notify("Event restored");
    requestAnimationFrame(() => (next?.isConnected ? next : table.current)?.focus());
    router.refresh();
  };

  const day = (at: Date) => (
    <time dateTime={at.toISOString()} title={exactTime(at, timeZone)}>
      {yearDate(at, today, timeZone)}
    </time>
  );

  return (
    <div ref={table} tabIndex={-1} className="@container/trash px-4 pt-4 pb-10 outline-none md:px-6">
      <Table label="Trash" className="rounded-md border border-line">
        <THead>
          <tr>
            <TH>Event</TH>
            <TH className="hidden @[640px]/trash:table-cell">When</TH>
            <TH className="hidden @[520px]/trash:table-cell">Deleted</TH>
            <TH>Deleted for good on</TH>
            <TH align="right">
              <span className="sr-only">Actions</span>
            </TH>
          </tr>
        </THead>
        <TBody>
          {shown.map((e) => {
            const Icon = KIND[e.kind].icon;
            const deleted = new Date(e.deletedAt);
            return (
              <tr key={e.id}>
                <TD className="py-2 font-medium">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon aria-hidden className="size-4 shrink-0 text-icon" />
                    <span className="min-w-0 break-words text-ink">{e.title}</span>
                  </span>
                </TD>
                <TD className="hidden py-2 text-ink-2 tabular-nums @[640px]/trash:table-cell">{eventWhen(e, timeZone, clock)}</TD>
                <TD className="hidden whitespace-nowrap text-ink-2 tabular-nums @[520px]/trash:table-cell">{day(deleted)}</TD>
                <TD className="whitespace-nowrap text-ink-2 tabular-nums">{day(new Date(deleted.getTime() + KEEP_DAYS * 24 * 60 * 60_000))}</TD>
                <TD align="right" className="py-1.5">
                  <Button
                    size="sm"
                    data-restore
                    aria-label={`Restore ${e.title}`}
                    loading={busy === e.id}
                    disabled={busy !== null && busy !== e.id}
                    onClick={(ev) => void bring(e, ev.currentTarget)}
                  >
                    Restore
                  </Button>
                </TD>
              </tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}

export function CalendarTrashSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-2 px-4 pt-4 md:px-6">
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function CalendarTrashLoadError() {
  const router = useRouter();
  return (
    <EmptyState title="The trash didn't load" action={<Button onClick={() => router.refresh()}>Try again</Button>}>
      Check your connection and try again.
    </EmptyState>
  );
}
