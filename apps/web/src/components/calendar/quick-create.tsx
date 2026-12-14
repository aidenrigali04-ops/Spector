"use client";

import { addDays, eventWhen, timedAt, type EventInputField, type EventKind } from "@spector/core";
import { MapPin, Scale, X } from "lucide-react";
import { Popover as RadixPopover, Tabs as RadixTabs } from "radix-ui";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { createEvent } from "@/app/(paper)/(app)/calendar/actions";
import { Button, floating, IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";

/*
 * Quick create (M2, Slice 2), as Google Calendar's: beside the draft a click or drag made on the week, a title and
 * the few fields most events need. Enter saves; More options takes what was typed to the full editor.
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
  matterId: string | null;
}

interface FoundMatter {
  id: string;
  name: string;
  clientName: string;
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
}: {
  draft: Draft | null;
  /** The draft's block on the grid: the popover opens beside it. */
  anchor: RefObject<HTMLElement | null>;
  timeZone: string;
  onClose: () => void;
  onSaved: (id: string) => void;
  onMore: (fields: QuickFields) => void;
}) {
  const titleId = useId();
  const [kind, setKind] = useState<"meeting" | "deadline">("meeting");
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [matter, setMatter] = useState<FoundMatter | null>(null);
  const [error, setError] = useState<{ field?: EventInputField; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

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
    matterId: matter?.id ?? null,
  });

  const save = async () => {
    if (saving) return;
    setSaving(true);
    const result = await createEvent(fields());
    setSaving(false);
    if (!result.ok) {
      setError({ field: result.field, message: result.message });
      return;
    }
    onSaved(result.id);
  };

  const when = eventWhen(fields(), timeZone);
  const titleError = error && (error.field === "title" || !error.field || error.field === "when") ? error.message : null;

  return (
    <RadixPopover.Root open onOpenChange={(open) => (open ? undefined : onClose())}>
      <RadixPopover.Anchor virtualRef={anchor as RefObject<HTMLElement>} />
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="right"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          aria-labelledby={titleId}
          className={cn(floating, "w-[min(24rem,calc(100vw-1rem))] p-0")}
          onInteractOutside={(e) => {
            // A click on the grid makes the next draft; the grid answers it.
            if ((e.target as Element | null)?.closest?.("[data-week-grid]")) e.preventDefault();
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
              <RadixTabs.Root value={kind} onValueChange={(v) => setKind(v as "meeting" | "deadline")}>
                <RadixTabs.List aria-label="What to create" className="flex gap-1">
                  {TABS.map((t) => (
                    <RadixTabs.Trigger
                      key={t.value}
                      value={t.value}
                      className="rounded-md px-2.5 py-1 text-sm font-medium text-ink-2 hover:bg-surface data-[state=active]:bg-cta-soft data-[state=active]:text-cta-ink"
                    >
                      {t.label}
                    </RadixTabs.Trigger>
                  ))}
                </RadixTabs.List>
              </RadixTabs.Root>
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
              <label className="flex items-center gap-2">
                <MapPin aria-hidden className="size-4 shrink-0 text-icon" />
                <Input aria-label="Location" placeholder="Add location" value={location} onChange={(e) => setLocation(e.target.value)} />
              </label>
              {error?.field === "location" ? <p className="text-xs text-danger">{error.message}</p> : null}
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

/** A matter the person may read, found by name, number or client. */
function MatterField({ matter, onChange, error }: { matter: FoundMatter | null; onChange: (m: FoundMatter | null) => void; error: string | null }) {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ search: string; matters: FoundMatter[] } | null>(null);
  const list = useId();
  const box = useRef<HTMLInputElement>(null);
  const found = search.trim() && result?.search === search ? result.matters : null;

  useEffect(() => {
    if (!search.trim()) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/crm/matters/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q: search }),
          signal: controller.signal,
        });
        if (res.ok) setResult({ search, matters: ((await res.json()) as { matters: FoundMatter[] }).matters });
      } catch {
        // Aborted by the next keystroke, or offline: the list stays as it was.
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search]);

  if (matter) {
    return (
      <div className="flex items-center gap-2 text-sm">
        <Scale aria-hidden className="size-4 shrink-0 text-icon" />
        <span className="min-w-0 flex-1 truncate text-ink">
          {matter.name} <span className="text-muted">· {matter.clientName}</span>
        </span>
        <IconButton
          label="Remove the matter"
          size="sm"
          onClick={() => {
            onChange(null);
            requestAnimationFrame(() => box.current?.focus());
          }}
        >
          <X />
        </IconButton>
      </div>
    );
  }
  return (
    <div className="relative">
      <label className="flex items-center gap-2">
        <Scale aria-hidden className="size-4 shrink-0 text-icon" />
        <Input
          ref={box}
          aria-label="Matter"
          placeholder="Add a matter"
          role="combobox"
          aria-expanded={found !== null}
          aria-controls={list}
          aria-invalid={error ? true : undefined}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      {error ? <p className="mt-1 text-xs text-danger">{error}</p> : null}
      {found !== null ? (
        <ul id={list} role="listbox" aria-label="Matters" className={cn(floating, "absolute inset-x-0 top-full z-10 mt-1 grid max-h-56 overflow-y-auto p-1")}>
          {found.length === 0 ? (
            <li className="px-2 py-1.5 text-xs text-muted">No matters match.</li>
          ) : (
            found.map((m) => (
              <li key={m.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(m);
                    setSearch("");
                  }}
                  className="grid w-full rounded-md px-2 py-1.5 text-left hover:bg-surface"
                >
                  <span className="truncate text-sm text-ink">{m.name}</span>
                  <span className="truncate text-xs text-muted">{m.clientName}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
