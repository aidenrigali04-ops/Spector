"use client";

import { eventWhen, timeRange, zoneCity, type CalendarColor, type CalendarId } from "@spector/core";
import { AlignLeft, Briefcase, Building2, Lock, MapPin, Pencil, Scale, Trash2, UserRound, Video, X, type LucideIcon } from "lucide-react";
import { Popover as RadixPopover } from "radix-ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useShell, type ContextRef } from "@/components/shell/shell-context";
import { buttonClass, floating, FOCUS_RING, IconButton, PILL_BASE } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { BusyBlock, WeekEvent } from "@/server/calendar/week";
import { calendarColor, KIND } from "./kinds";

/*
 * An event's card, as Google Calendar opens one: beside the event, over the grid, without hiding it. It says
 * what, when (and when in the event's own zone, if that's another), where, for which matter and client (chips
 * that open their records), who organized it, the kind's details and the notes. A busy block's card says only
 * Busy and whose. Esc, or a click away, closes it and focus goes back to the event. The organizer's card has Edit
 * (e) and Delete (Delete) beside Close, as Google Calendar's does.
 */

/** What opens a card in the grid: a click on one while a card is open moves the card there. */
export const OPENS_CARD = "[data-event-id], [data-busy]";

export type CardTarget =
  | { type: "event"; event: WeekEvent; from: HTMLElement }
  | { type: "busy"; busy: BusyBlock; from: HTMLElement };

const DETAILS: { key: "court" | "judge" | "courtroom" | "deponent" | "courtReporter"; label: string }[] = [
  { key: "court", label: "Court" },
  { key: "judge", label: "Judge" },
  { key: "courtroom", label: "Courtroom" },
  { key: "deponent", label: "Deponent" },
  { key: "courtReporter", label: "Court reporter" },
];

/** Where the keyboard goes once an event's block is gone: the next event on the week, the one before, or the week. */
function focusAfterDelete(from: HTMLElement | null, eventId: string): HTMLElement | null {
  const blocks = [...document.querySelectorAll<HTMLElement>("[data-week-grid] [data-event-id]")];
  const at = from ? blocks.indexOf(from) : -1;
  const other = (list: HTMLElement[]) => list.find((b) => b.dataset.eventId !== eventId);
  return other(blocks.slice(at + 1)) ?? other(blocks.slice(0, Math.max(at, 0)).reverse()) ?? document.querySelector<HTMLElement>("[data-week-hours]");
}

export function EventCard({
  target,
  timeZone,
  colorOf,
  onClose,
  canEdit,
  onEdit,
  onDelete,
}: {
  /** The event or busy block whose card is open, and the block it opens beside; null when none is. */
  target: CardTarget | null;
  /** The firm's zone, the grid's. */
  timeZone: string;
  colorOf?: (calendar: CalendarId) => CalendarColor;
  onClose: () => void;
  /** Whether the person may change an event: they organized it. */
  canEdit?: (event: WeekEvent) => boolean;
  onEdit?: (event: WeekEvent) => void;
  onDelete?: (event: WeekEvent) => void;
}) {
  const titleId = useId();
  const content = useRef<HTMLDivElement>(null);
  // The card stays drawn as it closes, so it can still say what it was about.
  const [last, setLast] = useState(target);
  if (target && target !== last) setLast(target);
  const card = target ?? last;
  const from = card?.from ?? null;
  const calendar = card ? (card.type === "event" ? card.event.calendar : card.busy.calendar) : null;
  const editable = card?.type === "event" && Boolean(canEdit?.(card.event)) ? card.event : null;

  // A delete takes the event's block away, so the keyboard goes to the next event, the one before, or the week.
  const afterDelete = useRef<HTMLElement | null>(null);
  const remove = (event: WeekEvent) => {
    afterDelete.current = focusAfterDelete(from, event.id);
    onDelete?.(event);
  };

  // While the organizer's card is open, e edits and Delete deletes, wherever the focus is (the card, or the event
  // it opened from), unless someone is typing or another dialog has the keyboard.
  const open = target !== null;
  useEffect(() => {
    if (!open || !editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (at?.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']") && !content.current?.contains(at)) return;
      if (e.key === "e" || e.key === "E") onEdit?.(editable);
      else if (e.key === "Delete" || e.key === "Backspace") {
        afterDelete.current = focusAfterDelete(from, editable.id);
        onDelete?.(editable);
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, editable, from, onEdit, onDelete]);

  return (
    <RadixPopover.Root open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <RadixPopover.Anchor virtualRef={{ current: from }} />
      <RadixPopover.Portal>
        {card ? (
          <RadixPopover.Content
            // A new event's card is a new card: it takes focus as it opens.
            key={card.type === "event" ? `e:${card.event.id}` : `b:${card.busy.key}`}
            ref={content}
            side="right"
            align="start"
            sideOffset={8}
            collisionPadding={8}
            hideWhenDetached
            aria-labelledby={titleId}
            style={calendarColor(calendar && colorOf ? colorOf(calendar) : "blue")}
            className={cn(
              floating,
              "relative w-[min(24rem,calc(100vw-1rem))] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-0",
            )}
            onOpenAutoFocus={(e) => {
              // The card itself takes focus, so a screen reader reads its title first.
              e.preventDefault();
              content.current?.focus();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const next = afterDelete.current;
              afterDelete.current = null;
              if (next?.isConnected) return next.focus({ preventScroll: true });
              // Back to the event, unless the click away landed on something that took focus (another event).
              const active = document.activeElement;
              if ((!active || active === document.body) && from?.isConnected) from.focus({ preventScroll: true });
            }}
            onInteractOutside={(e) => {
              // A click on an event (this one, or another the card moves to) is the event's to answer.
              if ((e.target as Element | null)?.closest?.(OPENS_CARD)) e.preventDefault();
            }}
          >
            <div className="flex justify-end gap-0.5 px-2 pt-2">
              {editable ? (
                <>
                  <IconButton label="Edit event" shortcut="E" size="sm" onClick={() => onEdit?.(editable)}>
                    <Pencil />
                  </IconButton>
                  <IconButton label="Delete event" shortcut="Delete" size="sm" onClick={() => remove(editable)}>
                    <Trash2 />
                  </IconButton>
                </>
              ) : null}
              <IconButton label="Close" size="sm" onClick={onClose}>
                <X />
              </IconButton>
            </div>
            {card.type === "event" ? <EventBody event={card.event} timeZone={timeZone} titleId={titleId} onClose={onClose} /> : <BusyBody busy={card.busy} titleId={titleId} />}
          </RadixPopover.Content>
        ) : null}
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

function EventBody({ event, timeZone, titleId, onClose }: { event: WeekEvent; timeZone: string; titleId: string; onClose: () => void }) {
  const { openRecord } = useShell();
  const kind = KIND[event.kind];
  const ownZone = otherZoneTimes(event, timeZone);
  const details = DETAILS.filter((d) => event[d.key]);
  const records: ContextRef[] = [
    ...(event.matter ? [{ kind: "matter" as const, id: event.matter.id, label: event.matter.name }] : []),
    ...(event.client ? [{ kind: "client" as const, id: event.client.id, label: event.client.name }] : []),
  ];
  return (
    <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 gap-y-3 px-4 pt-0 pb-4 text-sm text-ink">
      <kind.icon aria-hidden className="mt-[22px] size-4 text-[var(--cal)]" />
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-2">{kind.label}</p>
        <h2 id={titleId} className="mt-0.5 text-lg leading-snug font-semibold [overflow-wrap:anywhere]">
          {event.title}
        </h2>
        <p className="mt-1 text-ink-2 tabular-nums">{eventWhen(event, timeZone)}</p>
        {ownZone ? (
          <p className="text-muted tabular-nums" data-other-zone>
            {ownZone}
          </p>
        ) : null}
      </div>

      {event.location ? (
        <Row icon={MapPin}>
          <span className="[overflow-wrap:anywhere]">{event.location}</span>
        </Row>
      ) : null}

      {event.videoUrl && /^https:\/\//i.test(event.videoUrl) ? (
        <Row icon={Video}>
          <span className="flex min-w-0 items-center gap-2.5">
            <a href={event.videoUrl} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>
              Join
            </a>
            <span className="truncate text-muted">{event.videoUrl.replace(/^https:\/\//i, "")}</span>
          </span>
        </Row>
      ) : null}

      {records.length ? (
        <Row icon={Briefcase}>
          <span className="flex flex-wrap gap-1.5">
            {records.map((ref) => {
              const Icon = ref.kind === "matter" ? Briefcase : Building2;
              return (
                <button
                  key={`${ref.kind}:${ref.id}`}
                  type="button"
                  onClick={() => {
                    // The record opens in the preview beside the grid; the card gives way to it.
                    onClose();
                    openRecord(ref);
                  }}
                  className={cn(PILL_BASE, FOCUS_RING, "border-line bg-card text-ink hover:bg-surface")}
                >
                  <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />
                  <span className="truncate">{ref.label}</span>
                </button>
              );
            })}
          </span>
        </Row>
      ) : null}

      <Row icon={UserRound}>
        Organized by {event.organizer.name}
      </Row>

      {details.length ? (
        <Row icon={Scale}>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            {details.map((d) => (
              <div key={d.key} className="contents">
                <dt className="text-muted">{d.label}</dt>
                <dd className="[overflow-wrap:anywhere]">{event[d.key]}</dd>
              </div>
            ))}
          </dl>
        </Row>
      ) : null}

      {event.description ? (
        <Row icon={AlignLeft}>
          <p className="whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{event.description}</p>
        </Row>
      ) : null}

      {event.visibility === "private" ? (
        <Row icon={Lock}>
          <span className="text-ink-2">Private: colleagues see only Busy</span>
        </Row>
      ) : null}
    </div>
  );
}

function BusyBody({ busy, titleId }: { busy: BusyBlock; titleId: string }) {
  return (
    <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 gap-y-3 px-4 pt-0 pb-4 text-sm text-ink">
      <span aria-hidden className="calendar-busy mt-1.5 size-4 rounded-sm border border-dashed border-[color-mix(in_srgb,var(--cal)_55%,transparent)]" />
      <h2 id={titleId} className="text-lg leading-snug font-semibold">
        Busy
      </h2>
      <Row icon={UserRound}>
        {busy.who.name}
      </Row>
    </div>
  );
}

function Row({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <>
      <Icon aria-hidden className="mt-0.5 size-4 text-icon" />
      <div className="min-w-0">{children}</div>
    </>
  );
}

/** The event's times on its own zone's clocks, when they read differently from the firm's: "8:30 – 9:30 AM Chicago". */
function otherZoneTimes(event: WeekEvent, timeZone: string): string | null {
  if (event.allDay || !event.startsAt || !event.endsAt || event.timeZone === timeZone) return null;
  const theirs = timeRange(event.startsAt, event.endsAt, event.timeZone);
  return theirs === timeRange(event.startsAt, event.endsAt, timeZone) ? null : `${theirs} ${zoneCity(event.timeZone)}`;
}
