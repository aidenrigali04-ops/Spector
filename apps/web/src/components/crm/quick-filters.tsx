"use client";

import { clsx } from "clsx";
import { Check, ChevronDown, ListFilter, Search, X } from "lucide-react";
import { normalizeSearch } from "@spector/core";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { floating, Kbd, menuItem, menuLabel, menuSeparator } from "../ui";

/** How long typing must pause before the list follows it. */
const SEARCH_DELAY = 250;

/** Something else that can be done with what's typed in the search box, offered under it (filter-words.tsx). */
export interface SearchOffer {
  label: string;
  /** Whether what's typed is offered it. ⌘↵ does it whatever is typed. */
  fits: (text: string) => boolean;
  run: (text: string) => void;
  /** Something else was typed. */
  onType: () => void;
  /** Goes up each time it took what was typed, which leaves the box empty. */
  taken: number;
}

/**
 * The index's search box. The list follows as you type, after a short pause; Enter searches at
 * once and Esc clears. "/" jumps here from anywhere on the page outside a field.
 */
export function SearchBox({
  value,
  onSearch,
  label,
  placeholder,
  disabled,
  wide = false,
  offer,
}: {
  value: string;
  onSearch: (q: string) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
  /** As wide as what holds it, for a page that is a search. */
  wide?: boolean;
  offer?: SearchOffer;
}) {
  const [text, setText] = useState(value);
  // The value this box last sent, and the last one it was given: when the index's value changes
  // to something this box didn't send (Clear filters, Back), the box shows it. The index trims
  // what it's sent, so "smith " comes back as "smith": that's the same search, and the box keeps
  // the space, and whatever was typed after it.
  const [sent, setSent] = useState(value);
  const [given, setGiven] = useState(value);
  if (value !== given) {
    setGiven(value);
    if (normalizeSearch(value) !== normalizeSearch(sent)) {
      setSent(value);
      setText(value);
    }
  }

  const [taken, setTaken] = useState(offer?.taken ?? 0);
  if (offer && offer.taken !== taken) {
    setTaken(offer.taken);
    setSent("");
    setText("");
  }
  // Under the box while it's being typed in, until it's run or put away.
  const [here, setHere] = useState(false);
  const offered = Boolean(offer && here && offer.fits(text));
  const hintId = useId();

  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const run = () => {
    if (!offer || !text.trim()) return;
    window.clearTimeout(timer.current);
    // The button it was pressed on goes away.
    input.current?.focus();
    setHere(false);
    offer.run(text);
  };
  const send = (q: string) => {
    window.clearTimeout(timer.current);
    if (normalizeSearch(q) === normalizeSearch(sent)) return;
    setSent(q);
    onSearch(q);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The shell also hears "/" (for the chat composer, which this page doesn't have).
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          "input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']",
        )
      )
        return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className={clsx("relative w-full", !wide && "sm:w-72")} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHere(false)}>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
      />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={text}
        disabled={disabled}
        autoComplete="off"
        spellCheck={false}
        aria-describedby={offered ? hintId : undefined}
        onFocus={() => setHere(true)}
        onChange={(e) => {
          const q = e.target.value;
          setText(q);
          setHere(true);
          offer?.onType();
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => send(q), SEARCH_DELAY);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && offer && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            run();
          } else if (e.key === "Enter") send(text);
          else if (e.key === "Escape" && text) {
            e.preventDefault();
            e.stopPropagation();
            setText("");
            offer?.onType();
            send("");
          }
        }}
        className="h-8 w-full rounded-md border border-line-strong bg-paper pr-8 pl-8 text-sm text-ink shadow-xs transition-[border-color,box-shadow] duration-[var(--dur-fast)] outline-none placeholder:text-faint hover:border-[#c6ccd5] focus-visible:border-cta focus-visible:shadow-focus disabled:bg-surface max-sm:text-doc [&::-webkit-search-cancel-button]:appearance-none"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            offer?.onType();
            send("");
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-icon hover:bg-surface hover:text-ink"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
      {offered ? (
        <div className={clsx(floating, "absolute inset-x-0 top-full mt-1")}>
          {/* Pressed without leaving the box, so the box doesn't put it away first. */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={run} className={clsx(menuItem, "w-full hover:bg-surface max-sm:min-h-10")}>
            <ListFilter aria-hidden />
            <span id={hintId} className="min-w-0 flex-1 truncate text-left">
              {offer!.label}
            </span>
            <Kbd className="max-sm:hidden">⌘↵</Kbd>
          </button>
        </div>
      ) : null}
    </div>
  );
}

export interface FilterOption {
  value: string;
  label: string;
}

/** A quick filter's button; the board's pipeline menu wears it too. */
export const pill =
  "inline-flex h-8 max-w-64 items-center gap-1.5 rounded-md border px-2.5 text-sm font-medium whitespace-nowrap transition-colors duration-[var(--dur-fast)] disabled:pointer-events-none disabled:opacity-50 [&>svg]:size-3.5 [&>svg]:shrink-0";

/**
 * A quick filter: a button that names what it filters, opening a short list. With something
 * chosen it says what ("Attorney: Rachel Lee") and turns blue. Lists of several stay open while
 * you pick; a single choice closes the list.
 */
export function FilterMenu({
  label,
  options,
  selected,
  onChange,
  single = false,
  emptyText = "Nothing to filter by yet",
  disabled,
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  /** One choice at a time, like a date window. */
  single?: boolean;
  emptyText?: string;
  disabled?: boolean;
}) {
  const chosen = options.filter((o) => selected.includes(o.value));
  const summary =
    chosen.length === 0
      ? selected.length
        ? `${selected.length} selected`
        : null
      : chosen.length === 1 && chosen.length === selected.length
        ? chosen[0]!.label
        : `${chosen[0]!.label} +${selected.length - 1}`;

  const itemClass = clsx(menuItem, "relative pr-2 pl-8");
  const indicator = (
    <span className="absolute left-2 flex size-4 items-center justify-center">
      <DropdownMenu.ItemIndicator>
        <Check aria-hidden className="size-4 text-cta" />
      </DropdownMenu.ItemIndicator>
    </span>
  );

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        disabled={disabled}
        className={clsx(
          pill,
          summary
            ? "border-cta-line bg-cta-soft text-cta-ink hover:bg-cta-soft-hover data-[state=open]:bg-cta-soft-hover"
            : "border-line-strong bg-card text-ink-2 shadow-button hover:bg-surface data-[state=open]:bg-surface",
        )}
      >
        <span className="truncate">{summary ? `${label}: ${summary}` : label}</span>
        <ChevronDown aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={clsx(
            floating,
            "max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-64 overflow-y-auto",
          )}
        >
          <DropdownMenu.Label className={menuLabel}>{label}</DropdownMenu.Label>
          {options.length === 0 ? (
            <p className="px-2 py-1.5 text-sm text-muted">{emptyText}</p>
          ) : null}
          {single ? (
            <DropdownMenu.RadioGroup
              value={selected[0] ?? ""}
              onValueChange={(v) => onChange(v ? [v] : [])}
            >
              {options.map((o) => (
                <DropdownMenu.RadioItem key={o.value} value={o.value} className={itemClass}>
                  {indicator}
                  {o.label}
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          ) : (
            options.map((o) => (
              <DropdownMenu.CheckboxItem
                key={o.value}
                checked={selected.includes(o.value)}
                onCheckedChange={(on) =>
                  onChange(on ? [...selected, o.value] : selected.filter((v) => v !== o.value))
                }
                onSelect={(e) => e.preventDefault()}
                className={itemClass}
              >
                {indicator}
                <span className="truncate">{o.label}</span>
              </DropdownMenu.CheckboxItem>
            ))
          )}
          {selected.length ? (
            <>
              <DropdownMenu.Separator className={menuSeparator} />
              <DropdownMenu.Item className={clsx(menuItem, "pl-8")} onSelect={() => onChange([])}>
                Clear {label.toLowerCase()}
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
