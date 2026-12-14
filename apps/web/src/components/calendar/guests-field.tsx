"use client";

import { MAX_GUESTS, responseLabel } from "@spector/core";
import { CircleAlert, UsersRound, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { floating, IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Guest, Named } from "@/server/calendar/week";
import { AnswerMark } from "./answer-mark";

/** How many matches the list offers at once: enough to scan, few enough to stay beside the field. */
const SHOWN = 8;

/**
 * An event's guests (M2, Slice 4a): firm members picked by name, as chips that say each one's answer, with a
 * remove button. The search is a combobox like the matter's: the arrows move through the matches, Enter picks one
 * (and never sends the form around it), Esc closes the list and nothing else. Under it, each warning: someone outside
 * their working hours or out of office. They warn; the event still saves.
 */
export function GuestsField({
  guests,
  members,
  organizerId,
  onChange,
  error,
  warnings = [],
  readOnly = false,
  compact = false,
}: {
  guests: Guest[];
  /** The firm's members, who may be invited. */
  members: Named[];
  /** Never their own guest. */
  organizerId: string;
  onChange: (guests: Guest[]) => void;
  error?: string;
  warnings?: string[];
  readOnly?: boolean;
  /** A row without its heading, like quick create's others: the box's icon and placeholder say what it is. */
  compact?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const errorId = useId();
  const box = useRef<HTMLInputElement>(null);
  const invited = new Set(guests.map((g) => g.id));
  const typed = search.trim().toLowerCase();
  const found =
    open && typed ? members.filter((m) => m.id !== organizerId && !invited.has(m.id) && m.name.toLowerCase().includes(typed)).slice(0, SHOWN) : null;
  const at = found?.length ? Math.min(active, found.length - 1) : -1;
  const optionId = (i: number) => `${list}-${i}`;
  const full = guests.length >= MAX_GUESTS;

  if (readOnly && guests.length === 0) return null;

  const choose = (m: Named) => {
    onChange([...guests, { id: m.id, name: m.name, response: "needs_action", note: null }]);
    setSearch("");
    setActive(0);
  };
  const remove = (g: Guest) => {
    onChange(guests.filter((x) => x.id !== g.id));
    requestAnimationFrame(() => box.current?.focus());
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!found?.length) return;
      e.preventDefault();
      setActive((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    } else if (e.key === "Enter") {
      // A name typed and not yet picked isn't a reason to save without the guest.
      if (!typed) return;
      e.preventDefault();
      if (found && at >= 0) choose(found[at]!);
    } else if (e.key === "Escape" && found !== null) {
      // Closes the list only: the editor sees a handled Esc and stays open.
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="grid gap-1.5">
      {compact ? null : <span className="text-sm font-medium text-ink">Guests</span>}
      {guests.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {guests.map((g) => (
            <li key={g.id} data-guest-chip className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-line bg-card pr-0.5 pl-1.5 text-sm text-ink">
              <AnswerMark response={g.response} />
              <span className="truncate">
                {g.name}
                <span className="sr-only">, {responseLabel(g.response).toLowerCase()}</span>
              </span>
              {readOnly ? (
                <span aria-hidden className="w-1" />
              ) : (
                <IconButton label={`Remove ${g.name}`} size="sm" className="size-6 rounded-full" onClick={() => remove(g)}>
                  <X />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {readOnly ? null : (
        <div className="relative">
          <label className="flex items-center gap-2">
            <UsersRound aria-hidden className="size-4 shrink-0 text-icon" />
            <Input
              ref={box}
              aria-label="Guests"
              placeholder={full ? `Up to ${MAX_GUESTS} guests` : "Add guests"}
              disabled={full}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={Boolean(found?.length)}
              aria-controls={list}
              aria-activedescendant={at >= 0 ? optionId(at) : undefined}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              // Its list, or "No one in the firm matches.", is showing: an Esc here is the field's.
              data-list-open={found !== null || undefined}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOpen(true);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              onBlur={() => setOpen(false)}
              onFocus={() => setOpen(true)}
            />
          </label>
          {found?.length === 0 ? (
            <p role="status" className={cn(floating, "absolute inset-x-0 top-full z-10 mt-1 px-3 py-2 text-xs text-muted")}>
              No one in the firm matches.
            </p>
          ) : null}
          {found?.length ? (
            <ul id={list} role="listbox" aria-label="Firm members" className={cn(floating, "absolute inset-x-0 top-full z-10 mt-1 grid max-h-56 overflow-y-auto p-1")}>
              {found.map((m, i) => (
                <li
                  key={m.id}
                  id={optionId(i)}
                  role="option"
                  aria-selected={i === at}
                  // The box keeps focus, so the list stays open until the click picks.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(m)}
                  className={cn("cursor-pointer truncate rounded-md px-2 py-1.5 text-sm text-ink", i === at && "bg-surface")}
                >
                  {m.name}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      {error ? (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
      {warnings.length ? (
        <ul aria-live="polite" className="grid gap-1">
          {warnings.map((w) => (
            <li key={w} data-guest-warning className="flex items-start gap-1.5 text-xs text-ink-2">
              <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warn-mark" />
              {w}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
