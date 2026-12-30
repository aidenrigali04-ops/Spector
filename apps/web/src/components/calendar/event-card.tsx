"use client";

import {
  countSentence,
  describeRepeat,
  dueIn,
  eventWhen,
  guestSummary,
  isPrepared,
  MAX_GUEST_NOTE,
  notOver,
  parseRule,
  responseLabel,
  shortDate,
  timeRange,
  zonedParts,
  zoneCity,
  type CalendarColor,
  type CalendarId,
  type Clock,
  type GuestResponse,
} from "@spector/core";
import {
  AlignLeft,
  Bell,
  BookOpen,
  Briefcase,
  CalendarClock,
  Check,
  CircleCheck,
  Copy,
  FileText,
  Lock,
  MapPin,
  NotebookPen,
  Pencil,
  Repeat,
  RotateCcw,
  Scale,
  Trash2,
  UserRound,
  UsersRound,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { SpectorMark } from "../brand/logos";
import { RecordIcon } from "../brand/record-icon";
import { Popover as RadixPopover } from "radix-ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useShell, type ContextRef } from "@/components/shell/shell-context";
import { useViewportWidth } from "@/components/shell/use-layout";
import { Button, buttonClass, floating, FOCUS_RING, IconButton, Input, PILL_BASE } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ConfirmResult } from "@/app/(paper)/(app)/calendar/actions";
import type { BusyBlock, Guest, WeekEvent } from "@/server/calendar/week";
import { AnswerMark } from "./answer-mark";
import { type ConfirmCheck, DeadlineReviewPanel } from "./deadline-review";
import { DeleteDeadline } from "./delete-deadline";
import { calendarColor, deadlineDue, KIND } from "./kinds";
import { useCalendarPrefs } from "./prefs";
import { useNow } from "./use-now";
import { blockAfter, eventKey, landing } from "./occurrence";

/*
 * An event's card, as Google Calendar opens one: beside the event, over the grid, without hiding it. It says
 * what, when (and when in the event's own zone, if that's another), where, for which matter and client (chips
 * that open their records), who organized it, the kind's details and the notes. A busy block's card says only
 * Busy and whose. Esc, or a click away, closes it and focus goes back to the event. The organizer's card has Edit
 * (e) and Delete (Delete) beside Close, as Google Calendar's does.
 *
 * A deadline's card says, under its date, how far off it is, then what it counts from, its rule, its people and
 * its reminders. Its people (and its organizer) can Mark done, and its Delete asks why first.
 *
 * Guests are listed under the organizer, each with their answer and note. A guest's own card asks "Going?" with Yes,
 * No and Maybe, as Google Calendar's does, and takes a note for the organizer.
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

export function EventCard({
  target,
  timeZone,
  colorOf,
  onClose,
  canEdit,
  onEdit,
  onDuplicate,
  onDelete,
  today,
  viewerId,
  onDone,
  onConfirm,
  onRespond,
  onMeeting,
  onPrep,
  recap = false,
  now = null,
}: {
  /** The event or busy block whose card is open, and the block it opens beside; null when none is. */
  target: CardTarget | null;
  /** The firm's zone, the grid's. */
  timeZone: string;
  colorOf?: (calendar: CalendarId) => CalendarColor;
  onClose: () => void;
  /** Whether the person may change an event: they organized it, or it's a deadline of theirs. */
  canEdit?: (event: WeekEvent) => boolean;
  onEdit?: (event: WeekEvent) => void;
  /** A copy of the event in the editor, as the person's own; any event but a deadline, whoever organized it. */
  onDuplicate?: (event: WeekEvent) => void;
  /** A deadline comes with the reason the person gave. */
  onDelete?: (event: WeekEvent, reason?: string) => void;
  /** The firm's today, which a deadline counts down to. */
  today?: string;
  /** The signed-in person: a deadline they marked done says "you". */
  viewerId?: string;
  /** Mark done, and Mark not done. */
  onDone?: (event: WeekEvent, done: boolean) => void;
  /** A critical deadline's independent check (Slice 7a): the date the attorney counted and its basis. */
  onConfirm?: (event: WeekEvent, check: ConfirmCheck) => Promise<ConfirmResult>;
  /** A guest's answer, and the note with it when they wrote one ("" clears it). */
  onRespond?: (event: WeekEvent, response: GuestResponse, note?: string) => void;
  /** Its meeting in Meetings (M7, slice 3): a meeting's, hearing's, deposition's or consultation's, found or made. */
  onMeeting?: (event: WeekEvent) => void;
  /** Its prep brief, for one that isn't over and is on a client or a matter (Calendar's AI, part 4). */
  onPrep?: (event: WeekEvent) => void;
  /** Whether Meetings drafts a recap from a meeting's notes: one that's over says where that is. */
  recap?: boolean;
  /** When the page was read, to tell what's over. */
  now?: string | null;
}) {
  const titleId = useId();
  // A tab left open: what was ahead when the page was read may be over.
  const clock = useNow(now);
  const content = useRef<HTMLDivElement>(null);
  // The card stays drawn as it closes, so it can still say what it was about.
  const [last, setLast] = useState(target);
  if (target && target !== last) setLast(target);
  const card = target ?? last;
  const from = card?.from ?? null;
  const calendar = card ? (card.type === "event" ? card.event.calendar : card.busy.calendar) : null;
  const editable = card?.type === "event" && Boolean(canEdit?.(card.event)) ? card.event : null;
  const ahead = card?.type === "event" && clock !== null && notOver(card.event, new Date(clock), today ?? clock.slice(0, 10));

  // A delete takes the event's block away, so the keyboard goes to the next event, the one before, or the week. A
  // deadline asks why first: the card stays under the question, and Cancel leaves both as they were.
  const afterDelete = useRef<HTMLElement | null>(null);
  const [asking, setAsking] = useState<WeekEvent | null>(null);
  const deleted = useRef(false);
  const remove = (event: WeekEvent) => {
    if (event.kind === "deadline") {
      deleted.current = false;
      return setAsking(event);
    }
    afterDelete.current = blockAfter(eventKey(event), (key) => key !== eventKey(event), from);
    onDelete?.(event);
  };
  const removeDeadline = (event: WeekEvent, reason: string) => {
    deleted.current = true;
    afterDelete.current = blockAfter(eventKey(event), (key) => key !== eventKey(event), from);
    setAsking(null);
    onDelete?.(event, reason);
  };
  if (asking && (!card || card.type !== "event" || card.event.id !== asking.id)) setAsking(null);

  // While the organizer's card is open, e edits and Delete deletes, wherever the focus is (the card, or the event
  // it opened from), unless someone is typing or another dialog has the keyboard.
  const open = target !== null;
  // As quick create does: a phone has no room beside an event, and a card put there is off its screen.
  const phone = useViewportWidth() < 640;
  useEffect(() => {
    if (!open || !editable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (at?.closest("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']") && !content.current?.contains(at)) return;
      if (e.key === "e" || e.key === "E") onEdit?.(editable);
      else if (e.key === "Delete" || e.key === "Backspace") remove(editable);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <RadixPopover.Root open={target !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <RadixPopover.Anchor virtualRef={{ current: from }} />
      <RadixPopover.Portal>
        {card ? (
          <RadixPopover.Content
            // A new event's card is a new card: it takes focus as it opens.
            key={card.type === "event" ? `e:${eventKey(card.event)}` : `b:${card.busy.key}`}
            ref={content}
            side={phone ? "bottom" : "right"}
            align={phone ? "center" : "start"}
            sideOffset={8}
            collisionPadding={8}
            hideWhenDetached
            aria-labelledby={titleId}
            // Cards float above dialogs, so the card steps out of sight while its delete dialog asks.
            style={{ ...calendarColor(calendar && colorOf ? colorOf(calendar) : "blue"), ...(asking ? { visibility: "hidden" } : {}) }}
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
              const next = landing(afterDelete.current);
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
            onEscapeKeyDown={(e) => {
              // Esc in a note being written puts the note away; the card stays.
              if ((e.target as Element | null)?.closest?.("[data-note]")) e.preventDefault();
            }}
          >
            <div className="flex justify-end gap-0.5 px-2 pt-2">
              {editable ? (
                <>
                  <IconButton label={`Edit ${noun(editable)}`} shortcut="E" size="sm" onClick={() => onEdit?.(editable)}>
                    <Pencil />
                  </IconButton>
                  <IconButton label={`Delete ${noun(editable)}`} shortcut="Delete" size="sm" onClick={() => remove(editable)}>
                    <Trash2 />
                  </IconButton>
                </>
              ) : null}
              {card.type === "event" && card.event.kind !== "deadline" && onDuplicate ? (
                <IconButton label={`Duplicate ${noun(card.event)}`} size="sm" onClick={() => onDuplicate(card.event)}>
                  <Copy />
                </IconButton>
              ) : null}
              <IconButton label="Close" size="sm" onClick={onClose}>
                <X />
              </IconButton>
            </div>
            {card.type === "event" ? (
              <EventBody event={card.event} timeZone={timeZone} titleId={titleId} today={today} viewerId={viewerId} onClose={onClose} />
            ) : (
              <BusyBody busy={card.busy} titleId={titleId} />
            )}
            {card.type === "event" && card.event.deadline?.review ? (
              <DeadlineReviewPanel key={`${card.event.id}:${card.event.deadline.review.hash}`} event={card.event} viewerId={viewerId} onConfirm={onConfirm} />
            ) : null}
            {card.type === "event" && card.event.myResponse !== null && onRespond ? (
              <Going key={card.event.id} event={card.event} note={card.event.guests.find((g) => g.id === viewerId)?.note ?? null} onRespond={onRespond} />
            ) : null}
            {card.type === "event" && isPrepared(card.event.kind) && (onMeeting || onPrep) ? (
              <div className="flex flex-wrap items-center justify-end gap-2 px-4 pb-4">
                {ahead ? null : onMeeting && recap ? <p className="min-w-0 flex-1 text-xs text-muted">A recap, and what it left to do, can be drafted from its notes.</p> : null}
                {ahead && onPrep && (card.event.matter || card.event.client) ? (
                  <Button variant="secondary" size="sm" onClick={() => onPrep(card.event)}>
                    <SpectorMark size={14} />
                    Prep brief
                  </Button>
                ) : null}
                {onMeeting ? (
                  <Button variant="secondary" size="sm" onClick={() => onMeeting(card.event)}>
                    <NotebookPen aria-hidden />
                    Meeting notes
                  </Button>
                ) : null}
              </div>
            ) : null}
            {editable?.deadline ? (
              <div className="flex justify-end px-4 pb-4">
                {editable.deadline.done ? (
                  <Button variant="secondary" size="sm" onClick={() => onDone?.(editable, false)}>
                    <RotateCcw aria-hidden />
                    Mark not done
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => onDone?.(editable, true)}>
                    <Check aria-hidden />
                    Mark done
                  </Button>
                )}
              </div>
            ) : null}
            {/* Inside the card, so a click or the keyboard in the question is the card's own and doesn't close it. */}
            <DeleteDeadline
              key={asking?.id ?? "none"}
              title={asking?.title ?? ""}
              open={asking !== null}
              onCancel={() => setAsking(null)}
              onDelete={(reason) => asking && removeDeadline(asking, reason)}
              onCloseAutoFocus={(e) => {
                // Once deleted, the card closes too and sends the keyboard on; after Cancel, back where it was.
                if (deleted.current) e.preventDefault();
              }}
            />
          </RadixPopover.Content>
        ) : null}
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

function noun(event: WeekEvent): string {
  return event.kind === "deadline" ? "deadline" : "event";
}

function EventBody({
  event,
  timeZone,
  titleId,
  today,
  viewerId,
  onClose,
}: {
  event: WeekEvent;
  timeZone: string;
  titleId: string;
  today?: string;
  viewerId?: string;
  onClose: () => void;
}) {
  const { openRecord } = useShell();
  const kind = KIND[event.kind];
  const { clock } = useCalendarPrefs();
  const ownZone = otherZoneTimes(event, timeZone, clock);
  const repeats = repeatLine(event);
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
        <p className="mt-1 text-ink-2 tabular-nums">{eventWhen(event, timeZone, clock)}</p>
        {ownZone ? (
          <p className="text-muted tabular-nums" data-other-zone>
            {ownZone}
          </p>
        ) : null}
        {repeats ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-ink-2" data-repeat>
            <Repeat aria-hidden className="size-3.5 shrink-0 text-icon" />
            {repeats}
          </p>
        ) : null}
        {event.deadline ? <DeadlineStatus event={event} timeZone={timeZone} today={today} viewerId={viewerId} /> : null}
      </div>

      {event.deadline ? <DeadlineRows deadline={event.deadline} /> : null}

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
                  <RecordIcon kind={ref.kind} size={14} />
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

      {event.guests.length ? <GuestRows guests={event.guests} /> : null}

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

/** "3 guests: 2 yes, 1 awaiting", then each guest with their answer and the note they left. */
function GuestRows({ guests }: { guests: Guest[] }) {
  return (
    <Row icon={UsersRound}>
      <p>
        {`${guests.length} ${guests.length === 1 ? "guest" : "guests"}: `}
        <span className="text-ink-2">{guestSummary(guests)}</span>
      </p>
      <ul className="mt-2 grid gap-2">
        {guests.map((g) => {
          return (
            <li key={g.id} data-guest={g.id} className="flex items-start gap-2">
              <AnswerMark response={g.response} className="mt-0.5" />
              <div className="min-w-0">
                <p data-guest-name className="[overflow-wrap:anywhere]">
                  {g.name}
                  <span className="sr-only">, {responseLabel(g.response).toLowerCase()}</span>
                </p>
                {g.note ? (
                  <p data-guest-note className="text-ink-2 [overflow-wrap:anywhere]">
                    {g.note}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </Row>
  );
}

const ANSWERS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "maybe", label: "Maybe" },
] as const;

/**
 * A guest's own answer, at the foot of the card: Yes, No or Maybe, each saved as it's pressed, and a note for the
 * organizer. Esc, or Cancel, puts a note away unsaved and the keyboard goes back to Add a note.
 */
function Going({ event, note, onRespond }: { event: WeekEvent; note: string | null; onRespond: NonNullable<Parameters<typeof EventCard>[0]["onRespond"]> }) {
  const answer = event.myResponse!;
  const [writing, setWriting] = useState(false);
  const [draft, setDraft] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (writing) box.current?.focus();
    else if (back.current) {
      back.current = false;
      opener.current?.focus();
    }
  }, [writing]);
  const close = () => {
    back.current = true;
    setWriting(false);
  };
  return (
    <div className="border-t border-line px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden className="font-medium text-ink">
          Going?
        </span>
        <div role="group" aria-label="Going?" className="flex gap-1.5">
          {ANSWERS.map((a) => {
            const on = answer === a.value;
            return (
              <button
                key={a.value}
                type="button"
                aria-pressed={on}
                onClick={() => (on ? undefined : onRespond(event, a.value))}
                className={cn(
                  PILL_BASE,
                  FOCUS_RING,
                  "h-7 px-3",
                  on ? "border-cta-line bg-cta-soft font-medium text-cta-ink" : "border-line bg-card text-ink hover:bg-surface",
                )}
              >
                {on ? <Check aria-hidden className="size-3.5 shrink-0" /> : null}
                {a.label}
              </button>
            );
          })}
        </div>
      </div>
      {writing ? (
        <form
          data-note
          className="mt-2.5 flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            onRespond(event, answer, draft.trim());
            close();
          }}
        >
          <Input
            ref={box}
            inputSize="sm"
            className="min-w-0 flex-1"
            aria-label={`Note for ${event.organizer.name}`}
            placeholder={`A note for ${event.organizer.name}`}
            maxLength={MAX_GUEST_NOTE}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              close();
            }}
          />
          <Button type="submit" variant="primary" size="sm">
            Save note
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
        </form>
      ) : (
        <button
          ref={opener}
          type="button"
          onClick={() => {
            setDraft(note ?? "");
            setWriting(true);
          }}
          className={cn(FOCUS_RING, "mt-2 rounded-sm text-sm font-medium text-cta-ink hover:underline")}
        >
          {note ? "Edit note" : "Add a note"}
        </button>
      )}
    </div>
  );
}

/** Under a deadline's date: how far off it is, or who marked it done and when. */
function DeadlineStatus({ event, timeZone, today, viewerId }: { event: WeekEvent; timeZone: string; today?: string; viewerId?: string }) {
  const done = event.deadline!.done;
  if (done) {
    const who = done.by.id === viewerId ? "you" : done.by.name;
    return (
      <p data-done className="mt-1 flex items-center gap-1.5 text-ink-2">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-[var(--cal)]" />
        Done by {who} on {doneDay(done.at, timeZone, today)}
      </p>
    );
  }
  if (!today) return null;
  const due = deadlineDue(event, timeZone);
  const label = dueIn(due, today);
  return (
    <p data-due className={cn("mt-1 font-medium", due < today ? "text-danger" : due === today ? "text-ink" : "text-ink-2")}>
      {label}
    </p>
  );
}

/** What a deadline counts from, its rule, its people, and, while it's open, its reminders. */
function DeadlineRows({ deadline }: { deadline: NonNullable<WeekEvent["deadline"]> }) {
  const counted = deadline.countDays !== null && deadline.triggerEvent && deadline.triggerDate;
  return (
    <>
      {counted ? (
        <Row icon={CalendarClock}>
          <span className="[overflow-wrap:anywhere]">{countSentence(deadline.countDays!, deadline.triggerEvent!, deadline.triggerDate!)}</span>
        </Row>
      ) : deadline.triggerEvent && deadline.triggerDate ? (
        <Row icon={CalendarClock}>
          <span className="[overflow-wrap:anywhere]">
            Tied to {deadline.triggerEvent} ({shortDate(deadline.triggerDate)})
          </span>
        </Row>
      ) : null}
      {deadline.triggerSource ? (
        <Row icon={FileText}>
          <span className="[overflow-wrap:anywhere]">From {deadline.triggerSource}</span>
        </Row>
      ) : null}
      {deadline.rule || deadline.jurisdiction ? (
        <Row icon={BookOpen}>
          <span className="[overflow-wrap:anywhere]">{[deadline.rule, deadline.jurisdiction].filter(Boolean).join(", ")}</span>
        </Row>
      ) : null}
      <Row icon={UsersRound}>
        {deadline.responsible.name}, responsible. {deadline.backup ? `${deadline.backup.name}, backup.` : "No backup."}
      </Row>
      {deadline.done ? null : (
        <Row icon={Bell}>
          <span className="text-ink-2">Reminders 7, 3 and 1 days before, and that morning</span>
        </Row>
      )}
    </>
  );
}

/** "Dec 10", or "Dec 10, 2025" in another year than today's. */
function doneDay(at: string, timeZone: string, today?: string): string {
  const day = zonedParts(new Date(at), timeZone).date;
  const sameYear = today ? day.slice(0, 4) === today.slice(0, 4) : true;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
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

/** The event's times on its own zone's clocks, when they read differently from the person's: "8:30 – 9:30 AM Chicago". */
function otherZoneTimes(event: WeekEvent, timeZone: string, clock: Clock): string | null {
  if (event.allDay || !event.startsAt || !event.endsAt || event.timeZone === timeZone) return null;
  const theirs = timeRange(event.startsAt, event.endsAt, event.timeZone, clock);
  return theirs === timeRange(event.startsAt, event.endsAt, timeZone, clock) ? null : `${theirs} ${zoneCity(event.timeZone)}`;
}

/** How a repeating event repeats ("Weekly on Tuesday"), read from the day its occurrence was due; null for one that doesn't. */
function repeatLine(event: WeekEvent): string | null {
  const rule = event.repeat ? parseRule(event.repeat) : null;
  if (!rule) return null;
  const key = event.occurrence ?? event.startsAt ?? event.startDate;
  if (!key) return null;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : zonedParts(new Date(key), event.timeZone).date;
  return describeRepeat(rule, day);
}
