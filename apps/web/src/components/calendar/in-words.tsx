"use client";

import { addDays, clockLabel, eventWhen, lengthInWords, longDay, saysAnEvent, slotInWords, timedAt, zonedParts, type Clock, type EventInWords, type ReadInWords, type Slot, type WordsKind, type WordsMatter } from "@spector/core";
import { Sparkles } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAsking } from "@/components/ai/asking";
import { SpectorMark } from "@/components/brand/logos";
import { Button, Radios } from "@/components/ui";
import { cn } from "@/lib/cn";
import { KIND } from "./kinds";
import { useCalendarPrefs } from "./prefs";

/*
 * An event in words (Calendar's AI, part 1): "Prep Sam for the Bellhaven hearing Thu 10-11 at her office", typed as
 * the title in quick create or the full editor. A button under it has Spector say how it reads the line, and Apply fills the form in. What it
 * couldn't read is said there, and left as it was. Nothing is saved until the person presses Save.
 */

/** When a slot is, as the event's card will say it. */
export const slotWhen = (slot: Slot, timeZone: string, clock: Clock): string =>
  eventWhen(slot.allDay ? { allDay: true, startsAt: null, endsAt: null, startDate: slot.day, endDate: addDays(slot.day, 1) } : { allDay: false, ...timedAt(slot.day, slot.start, slot.end, timeZone), startDate: null, endDate: null }, timeZone, clock);

const SAYS: Record<Exclude<ReadInWords["status"], "read">, string> = {
  none: "Spector found nothing to put on the calendar in this.",
  away: "For time off, choose Out of office under Kind in the full editor.",
  refused: "Spector couldn't read this.",
};

/** What the form holds already, which stays. */
export interface Held {
  matter: { id: string; name: string; clientName: string } | null;
  /** The client it's for, when it has no matter. */
  client: { id: string; name: string } | null;
  location: string;
  /** The kind the person chose, when it isn't the one a form starts with. */
  kind: Exclude<WordsKind, "meeting"> | null;
  /** It runs over more than one day, which a new day doesn't change. */
  long?: boolean;
}

export function InWords({
  text,
  slot,
  timeZone,
  held,
  onApply,
}: {
  /** The title, as it's typed. */
  text: string;
  /** Where the event is on the grid now. */
  slot: Slot;
  timeZone: string;
  held: Held;
  onApply: (event: EventInWords, slot: Slot) => void;
}) {
  const typed = text.trim();
  const { asked, send, stop, dismiss } = useAsking<{ typed: string }, { read: ReadInWords }>("calendar:in-words", (got) => (typeof got.status === "string" ? { read: got as unknown as ReadInWords } : null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => dismiss, []);
  // What was read is of the words as they were: with others typed it's gone.
  const reply = asked?.typed === typed ? asked.reply : null;
  const asking = reply?.status === "asking";
  const read = reply?.status === "read" && reply.read.status === "read" ? reply.read.event : null;
  if (!reply && !saysAnEvent(typed)) return null;
  const said = read ? "Spector has read it. Check it, then apply it." : reply?.status === "read" && reply.read.status !== "read" ? SAYS[reply.read.status] : reply?.status === "failed" ? reply.message : asking ? "Reading…" : null;
  const again = reply?.status === "failed" ? !reply.final : reply?.status !== "read";
  return (
    <>
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", !read && "mt-1.5")}>
        {again ? (
          <Button size="sm" loading={asking} onClick={() => void send({ typed }, "/api/calendar/in-words", { text: typed, matterId: held.matter?.id ?? null, clientId: held.matter ? null : (held.client?.id ?? null), kind: held.kind, slot })}>
            <Sparkles aria-hidden className="size-3.5" />
            Fill in with Spector
          </Button>
        ) : null}
        {asking ? (
          <Button size="sm" variant="ghost" onClick={stop}>
            Stop
          </Button>
        ) : null}
        <p role="status" className={cn("text-xs text-ink-2 empty:hidden", (asking || read) && "sr-only")}>
          {said}
        </p>
      </div>
      {read && reply?.status === "read" ? <Preview key={reply.sendId} event={read} slot={slot} timeZone={timeZone} held={held} onApply={onApply} onDismiss={dismiss} /> : null}
    </>
  );
}

/** The form was filled in, until the title is changed: a way back to what was there. */
export function FilledIn({ onUndo }: { onUndo: () => void }) {
  return (
    <p className="mt-1.5 flex items-center gap-1 text-xs text-ink-2">
      <span role="status">Filled in by Spector.</span>
      <Button size="sm" variant="ghost" onClick={onUndo}>
        Undo
      </Button>
    </p>
  );
}

function Preview({ event, slot, timeZone, held, onApply, onDismiss }: { event: EventInWords; slot: Slot; timeZone: string; held: Held; onApply: (event: EventInWords, slot: Slot) => void; onDismiss: () => void }) {
  const heading = useId();
  const { clock } = useCalendarPrefs();
  const [picked, setPicked] = useState<WordsMatter | null>(null);
  const apply = useRef<HTMLButtonElement>(null);
  // The button that asked is gone, and the keyboard with it, unless the person has gone on to another field.
  useEffect(() => {
    if (!document.activeElement?.matches("input, textarea, select, button")) apply.current?.focus();
  }, []);
  const to = slotInWords(event, slot);
  const anotherYear = to.day.slice(0, 4) !== zonedParts(new Date(), timeZone).date.slice(0, 4);
  const matter = event.matter ?? picked;
  const staying = held.matter ? `${held.matter.name} · ${held.matter.clientName} (stays)` : null;
  const place = event.location && held.location.trim() ? `${held.location.trim()} (what you typed stays)` : event.location;
  const notes = [
    // A deadline without an hour is for the whole day.
    ...(event.kind !== "deadline" && event.when.start === null && !to.allDay ? [`No start time was read, so it stays at ${clockLabel(to.start, clock)}.`] : []),
    ...(held.long && event.when.start === null && event.when.minutes === null ? ["It still runs over more than one day."] : []),
    ...lengthInWords(event, slot),
    ...event.notes,
  ];
  const which = event.matters.length > 1 ? "Which matter?" : "Is it for this matter?";
  const rows: [string, string | null][] = [
    ["Matter", staying ?? (matter ? `${matter.name} · ${matter.clientName}` : null)],
    ["Client", held.client && !staying && !matter ? `${held.client.name} (stays)` : null],
    ["Guests", event.guests.map((g) => g.name).join(", ") || null],
    ["Location", place],
    ["Description", event.description],
  ];
  return (
    <section aria-labelledby={heading} className="mt-2 grid gap-2 rounded-md border border-line-strong bg-paper p-3 text-sm text-ink shadow-button">
      <h3 id={heading} className="flex items-center gap-1.5 text-xs font-semibold text-ink-2">
        <SpectorMark size={14} /> Spector reads it as
      </h3>
      <div>
        <p className="font-semibold break-words">{event.title}</p>
        <p className="text-ink-2">
          {KIND[event.kind].label} · {anotherYear ? slotWhen(to, timeZone, clock).replace(longDay(to.day), `${longDay(to.day)}, ${to.day.slice(0, 4)}`) : slotWhen(to, timeZone, clock)}
        </p>
      </div>
      {rows.some(([, value]) => value) ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          {rows.map(([label, value]) =>
            value ? (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd className="min-w-0 break-words">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      ) : null}
      {event.matters.length ? (
        <div className="grid gap-1.5">
          <p aria-hidden className="text-muted">
            {which}
          </p>
          <Radios
            aria-label={which}
            className="gap-1.5"
            value={picked?.id ?? "none"}
            onValueChange={(id) => setPicked(event.matters.find((m) => m.id === id) ?? null)}
            options={[...event.matters.map((m) => ({ value: m.id, label: m.name, hint: m.clientName })), { value: "none", label: event.matters.length > 1 ? "None of these" : "No" }]}
          />
        </div>
      ) : null}
      {notes.length ? (
        <ul className="grid gap-0.5 text-xs text-ink-2">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center gap-2">
        <Button ref={apply} size="sm" onClick={() => onApply({ ...event, matter }, to)}>
          Apply
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
      </div>
    </section>
  );
}
