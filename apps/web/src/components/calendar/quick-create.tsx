"use client";

import { addDays, eventWhen, timedAt, type EventInputField, type EventKind } from "@spector/core";
import { AlignLeft, MapPin, X } from "lucide-react";
import { Popover as RadixPopover } from "radix-ui";
import { useId, useState, type RefObject } from "react";
import { createEvent } from "@/app/(paper)/(app)/calendar/actions";
import { useViewportWidth } from "@/components/shell/use-layout";
import { Button, floating, IconButton, Input, Segmented } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Guest, Named } from "@/server/calendar/week";
import { GuestsField } from "./guests-field";
import { MatterField, type FoundMatter } from "./matter-field";
import { useCalendarPrefs } from "./prefs";

/*
 * Quick create (M2, Slice 2), as Google Calendar's: beside the draft a click or drag made on the week, a title and
 * the few fields most events need, guests among them (Slice 4a). Enter saves; More options takes what was typed to
 * the full editor.
 */

/** A draft on the grid: a span of minutes on a day, or a whole day. */
export type Draft = { allDay: false; day: string; start: number; end: number } | { allDay: true; day: string };

/** What quick create hands the full editor. */
export interface QuickFields {
  kind: EventKind;
  title: string;
  allDay: boolean;
  startsAt: string | null;
  endsAt: string | null;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  location: string | null;
  description: string | null;
  matterId: string | null;
  guestIds: string[];
}

const TABS: { value: "meeting" | "deadline"; label: string }[] = [
  { value: "meeting", label: "Event" },
  { value: "deadline", label: "Deadline" },
];

export function QuickCreate({
  draft,
  anchor,
  timeZone,
  onClose,
  onSaved,
  onMore,
  members,
  organizerId,
  initialGuests = [],
}: {
  draft: Draft | null;
  /** The draft's block on the grid: the popover opens beside it. */
  anchor: RefObject<HTMLElement | null>;
  timeZone: string;
  onClose: () => void;
  /** The new event's id, and whether it was a meeting or a deadline. */
  onSaved: (id: string, kind: "meeting" | "deadline") => void;
  onMore: (fields: QuickFields) => void;
  /** The firm's members, who may be invited to an event. */
  members: Named[];
  /** Who makes it: never their own guest. */
  organizerId: string;
  /** Who it starts with as guests: Meet with's colleagues. */
  initialGuests?: Named[];
}) {
  const titleId = useId();
  const { clock } = useCalendarPrefs();
  const [kind, setKind] = useState<"meeting" | "deadline">("meeting");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [matter, setMatter] = useState<FoundMatter | null>(null);
  const [guests, setGuests] = useState<Guest[]>(() => initialGuests.map((m) => ({ id: m.id, name: m.name, response: "needs_action", note: null })));
  const [error, setError] = useState<{ field?: EventInputField; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // A phone has no room beside a day column: it opens below the draft, where it can shift to stay on screen.
  const phone = useViewportWidth() < 640;

  if (!draft) return null;

  const fields = (): QuickFields => ({
    kind,
    title: title.trim(),
    allDay: draft.allDay,
    ...(draft.allDay
      ? { startsAt: null, endsAt: null, startDate: draft.day, endDate: addDays(draft.day, 1) }
      : { ...timedAt(draft.day, draft.start, draft.end, timeZone), startDate: null, endDate: null }),
    timeZone,
    location: location.trim() || null,
    description: description.trim() || null,
    matterId: matter?.id ?? null,
    // A deadline has no guests; the ones picked come back if Event is picked again.
    guestIds: kind === "meeting" ? guests.map((g) => g.id) : [],
  });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const result = await createEvent(fields()).catch(() => ({ ok: false as const, field: undefined, message: "Couldn't save the event. Try again." }));
    setSaving(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      return;
    }
    onSaved(result.id, kind);
  };

  const when = eventWhen(fields(), timeZone, clock);
  const titleError = error && (error.field === "title" || !error.field || error.field === "when") ? error.message : null;

  return (
    <RadixPopover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      <RadixPopover.Anchor virtualRef={anchor as RefObject<HTMLElement>} />
      <RadixPopover.Portal>
        <RadixPopover.Content
          side={phone ? "bottom" : "right"}
          align={phone ? "center" : "start"}
          sideOffset={8}
          collisionPadding={8}
          aria-labelledby={titleId}
          className={cn(floating, "w-[min(24rem,calc(100vw-1rem))] p-0")}
          onCloseAutoFocus={(e) => {
            // Its draft goes with it, so the keyboard goes back to the week, unless a click away took it somewhere.
            e.preventDefault();
            const active = document.activeElement;
            if (!active || active === document.body) document.querySelector<HTMLElement>("[data-view-body]")?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(e) => {
            // Esc in the matter search closes its list first; the popover waits for the next one.
            if ((e.target as Element | null)?.closest?.("[data-list-open]")) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            // A click on the grid makes the next draft; the grid answers it.
            if ((e.target as Element | null)?.closest?.("[data-calendar-view]")) e.preventDefault();
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="flex items-center justify-between px-4 pt-3">
              <h2 id={titleId} className="sr-only">
                New event
              </h2>
              <Segmented aria-label="What to create" size="sm" value={kind} onValueChange={setKind} options={TABS} />
              <IconButton label="Close" size="sm" onClick={onClose}>
                <X />
              </IconButton>
            </div>
            <div className="grid gap-3 px-4 pt-3 pb-4">
              <div>
                <input
                  autoFocus
                  aria-label="Title"
                  placeholder={kind === "deadline" ? "What's due" : "Add title"}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (error) setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                    // Saved here, not by the form's own Enter, so it saves once.
                    e.preventDefault();
                    void save();
                  }}
                  aria-invalid={titleError ? true : undefined}
                  aria-describedby={titleError ? `${titleId}-error` : undefined}
                  className="w-full border-b border-line bg-transparent pb-1.5 text-lg text-ink outline-none placeholder:text-muted focus:border-cta aria-[invalid=true]:border-danger"
                />
                {titleError ? (
                  <p id={`${titleId}-error`} role="alert" className="mt-1 text-xs text-danger">
                    {titleError}
                  </p>
                ) : null}
              </div>
              <p className="text-sm text-ink-2">{when}</p>
              <MatterField matter={matter} onChange={setMatter} error={error?.field === "matterId" ? error.message : null} />
              {kind === "meeting" ? (
                <GuestsField
                  compact
                  guests={guests}
                  members={members}
                  organizerId={organizerId}
                  onChange={(next) => {
                    setGuests(next);
                    if (error?.field === "guestIds") setError(null);
                  }}
                  error={error?.field === "guestIds" ? error.message : undefined}
                />
              ) : null}
              <label className="flex items-center gap-2">
                <MapPin aria-hidden className="size-4 shrink-0 text-icon" />
                <Input aria-label="Location" placeholder="Add location" value={location} onChange={(e) => setLocation(e.target.value)} />
              </label>
              {error?.field === "location" ? <p className="text-xs text-danger">{error.message}</p> : null}
              <label className="flex items-center gap-2">
                <AlignLeft aria-hidden className="size-4 shrink-0 text-icon" />
                <Input aria-label="Description" placeholder="Add description" value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
              {error?.field === "description" ? <p className="text-xs text-danger">{error.message}</p> : null}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2.5">
              <Button type="button" variant="ghost" onClick={() => onMore(fields())}>
                More options
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                Save
              </Button>
            </div>
          </form>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
