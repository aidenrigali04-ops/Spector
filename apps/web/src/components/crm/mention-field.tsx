"use client";

import { scrollWithin } from "@/lib/scroll-within";
import { clsx } from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { Avatar, Textarea } from "../ui";

/*
 * A note field that @mentions colleagues, as Slack's and HubSpot's do: an @ at the start of a word
 * lists the firm's members, typing narrows the list (by first name, last name or the whole name),
 * the arrow keys move through it, and Enter or Tab writes "@Marcus Ortiz " in place. Esc closes the
 * list and leaves the sheet open. The text is what's kept: the server reads the mentions from it.
 */

export interface MentionMember {
  id: string;
  name: string;
}

/** An @ before the caret, and what's been typed after it. */
interface Query {
  at: number;
  text: string;
}

/** Letters, digits and what an email address uses: an @ after one of these is inside a word. */
const WORDY = /[\p{L}\p{N}._%+-]/u;
/** Past this many characters after an @, it's not a name being typed. */
const LONGEST = 40;
/** How many colleagues the list shows at once. */
const SHOWN = 6;

function queryAt(value: string, caret: number): Query | null {
  for (let i = caret - 1; i >= 0 && caret - i <= LONGEST + 1; i--) {
    const ch = value[i]!;
    if (ch === "\n") return null;
    if (ch === "@") return i > 0 && WORDY.test(value[i - 1]!) ? null : { at: i, text: value.slice(i + 1, caret) };
  }
  return null;
}

/** Colleagues whose name starts with what was typed, or one of whose names does. */
function suggest(members: readonly MentionMember[], typed: string): MentionMember[] {
  const q = typed.toLocaleLowerCase();
  if (!q) return members.slice(0, SHOWN);
  if (/^\s/.test(q)) return [];
  const words = !/\s/.test(q);
  return members
    .filter((m) => {
      const name = m.name.toLocaleLowerCase();
      return name.startsWith(q) || (words && name.split(/\s+/).some((w) => w.startsWith(q)));
    })
    .slice(0, SHOWN);
}

export function MentionField({
  id,
  value,
  onChange,
  members,
  placeholder,
  invalid,
  describedBy,
  autoFocus,
  rows = 5,
  onListOpen,
  onSubmit,
  label,
  maxLength,
  className,
  onEscape,
  onFocusChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Who can be mentioned, A to Z. */
  members: readonly MentionMember[];
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  autoFocus?: boolean;
  rows?: number;
  /** Tells the sheet whether the list is open, so its Esc closes the list first. */
  onListOpen?: (open: boolean) => void;
  /** Cmd/Ctrl+Enter. */
  onSubmit?: () => void;
  /** Its name, where no label element names it (a comment box). */
  label?: string;
  maxLength?: number;
  className?: string;
  /** Esc with the list closed (a comment box cancels); with it open, Esc only closes the list. */
  onEscape?: () => void;
  onFocusChange?: (focused: boolean) => void;
}) {
  const listId = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  /** The @ whose list Esc closed: it stays closed until another @ is typed. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [active, setActive] = useState(0);
  /** Where the caret goes once a picked name is in the text. */
  const placeCaret = useRef<number | null>(null);

  const query = focused && caret !== null ? queryAt(value, caret) : null;
  const options = query && query.at !== dismissed ? suggest(members, query.text) : [];
  const open = options.length > 0;
  const current = Math.min(active, options.length - 1);

  // A new query starts at the top of its list.
  const typed = query ? `${query.at}:${query.text}` : "";
  const [shownFor, setShownFor] = useState(typed);
  if (shownFor !== typed) {
    setShownFor(typed);
    setActive(0);
  }

  useEffect(() => onListOpen?.(open), [open, onListOpen]);
  useEffect(() => {
    if (open) scrollWithin(list.current, { block: "nearest" });
  }, [open]);
  useEffect(() => {
    if (placeCaret.current === null || !field.current) return;
    field.current.setSelectionRange(placeCaret.current, placeCaret.current);
    setCaret(placeCaret.current);
    placeCaret.current = null;
  }, [value]);

  const read = (el: HTMLTextAreaElement) => setCaret(el.selectionStart === el.selectionEnd ? el.selectionStart : null);

  const pick = (member: MentionMember) => {
    if (!query || caret === null) return;
    const after = value.slice(caret);
    const inserted = `@${member.name}${/^\s/.test(after) ? "" : " "}`;
    placeCaret.current = query.at + inserted.length;
    onChange(value.slice(0, query.at) + inserted + after);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSubmit?.();
      return;
    }
    if (!open) {
      if (e.key === "Escape" && onEscape) {
        e.preventDefault();
        e.stopPropagation();
        onEscape();
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
    } else if ((e.key === "Enter" && !e.shiftKey && !e.altKey) || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      pick(options[current]!);
    } else if (e.key === "Escape") {
      // The sheet doesn't close on this Esc: it checks onListOpen first. A comment box isn't cancelled by it.
      if (onEscape) e.stopPropagation();
      setDismissed(query!.at);
    }
  };

  return (
    <div className="relative">
      <Textarea
        ref={field}
        id={id}
        rows={rows}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label={label}
        maxLength={maxLength}
        className={className}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-autocomplete="list"
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        onChange={(e) => {
          onChange(e.target.value);
          read(e.target);
          // Another @ opens its list again.
          if (dismissed !== null && queryAt(e.target.value, e.target.selectionStart)?.at !== dismissed) setDismissed(null);
        }}
        onSelect={(e) => read(e.currentTarget)}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          setFocused(true);
          onFocusChange?.(true);
          read(e.currentTarget);
        }}
        onBlur={() => {
          setFocused(false);
          onFocusChange?.(false);
        }}
      />
      {open ? (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Mention a colleague"
          // Choosing with the mouse keeps the caret in the note.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-10 mt-1 max-w-72 rounded-lg bg-card p-1 text-sm text-ink shadow-float animate-rise"
        >
          {options.map((m, i) => (
            <li
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === current}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(m)}
              className={clsx("flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5", i === current && "bg-surface")}
            >
              <Avatar name={m.name} size="xs" />
              <span className="truncate">{m.name}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
