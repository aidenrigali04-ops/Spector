"use client";

import { UsersRound } from "lucide-react";
import { useId, useState, type Ref } from "react";
import { floating, Input } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Named } from "@/server/calendar/week";

/** How many matches the list offers at once: enough to scan, few enough to stay beside the field. */
const SHOWN = 8;

/**
 * A firm member found by name (M2, Slice 4a), for Guests and Meet with. A combobox like the matter's: the arrows move
 * through the matches, Enter picks one (and never sends the form around it), Esc closes the list and nothing else.
 */
export function PersonSearch({
  members,
  exclude,
  onPick,
  label,
  placeholder,
  disabled = false,
  invalid = false,
  describedBy,
  inputRef,
}: {
  members: Named[];
  /** Never offered: already picked, or the organizer. */
  exclude: Set<string>;
  onPick: (member: Named) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const list = useId();
  const typed = search.trim().toLowerCase();
  const found = open && typed ? members.filter((m) => !exclude.has(m.id) && m.name.toLowerCase().includes(typed)).slice(0, SHOWN) : null;
  const at = found?.length ? Math.min(active, found.length - 1) : -1;
  const optionId = (i: number) => `${list}-${i}`;

  const choose = (m: Named) => {
    onPick(m);
    setSearch("");
    setActive(0);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!found?.length) return;
      e.preventDefault();
      setActive((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    } else if (e.key === "Enter") {
      // A name typed and not yet picked isn't a reason to send the form without the person.
      if (!typed) return;
      e.preventDefault();
      if (found && at >= 0) choose(found[at]!);
    } else if (e.key === "Escape" && found !== null) {
      // Closes the list only: what holds the field sees a handled Esc and stays open.
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <label className="flex items-center gap-2">
        <UsersRound aria-hidden className="size-4 shrink-0 text-icon" />
        <Input
          ref={inputRef}
          aria-label={label}
          placeholder={placeholder}
          disabled={disabled}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={Boolean(found?.length)}
          aria-controls={list}
          aria-activedescendant={at >= 0 ? optionId(at) : undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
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
  );
}
