"use client";

import { MAX_GUESTS, responseLabel } from "@spector/core";
import { CircleAlert, X } from "lucide-react";
import { useId, useRef } from "react";
import { IconButton } from "@/components/ui";
import type { Guest, Named } from "@/server/calendar/week";
import { AnswerMark } from "./answer-mark";
import { PersonSearch } from "./person-search";

/**
 * An event's guests (M2, Slice 4a): firm members picked by name (PersonSearch), as chips that say each one's answer,
 * with a remove button. Under them, each warning: someone outside their working hours or out of office. They warn;
 * the event still saves.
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
  const errorId = useId();
  const box = useRef<HTMLInputElement>(null);
  const full = guests.length >= MAX_GUESTS;

  if (readOnly && guests.length === 0) return null;

  const remove = (g: Guest) => {
    onChange(guests.filter((x) => x.id !== g.id));
    requestAnimationFrame(() => box.current?.focus());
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
        <PersonSearch
          inputRef={box}
          members={members}
          exclude={new Set([organizerId, ...guests.map((g) => g.id)])}
          onPick={(m) => onChange([...guests, { id: m.id, name: m.name, response: "needs_action", note: null }])}
          label="Guests"
          placeholder={full ? `Up to ${MAX_GUESTS} guests` : "Add guests"}
          disabled={full}
          invalid={Boolean(error)}
          describedBy={error ? errorId : undefined}
        />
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
