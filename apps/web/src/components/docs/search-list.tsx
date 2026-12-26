"use client";

import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useEffect, useEffectEvent, useId, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";

/*
 * A search field over a list, as a WAI-ARIA combobox: the keyboard stays in the field while ↑ and ↓
 * move through the list (wrapping) and Enter picks the current one; the pointer picks with a click.
 * Help > Search the menus and File > Open are made of it. An option that can't be picked now stays
 * in the list, dimmed (aria-disabled), and Enter on it does nothing. Beside a preview (Insert > Clause:
 * `onCurrent`), a click makes an option the current one to read, and a double click or Enter picks it.
 */

export interface SearchOption {
  key: string;
  label: string;
  /** Under the label, quieter: where it is. */
  detail?: string;
  /** At the right: its keys, or when it was opened. */
  aside?: string;
  disabled?: boolean;
}

export function SearchList({
  label,
  placeholder,
  query,
  onQuery,
  options,
  onChoose,
  onCurrent,
  filter,
  empty,
  busy = false,
}: {
  /** What the list is, for screen readers. */
  label: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  options: SearchOption[];
  onChoose: (key: string) => void;
  /** Hears which option is the current one, for a preview beside the list. The pointer then only picks on a double click. */
  onCurrent?: (key: string | null) => void;
  /** Between the field and the list: what narrows it besides the words typed. */
  filter?: React.ReactNode;
  /** Said when nothing matches. */
  empty: string;
  /** The options for these words are still coming. The ones before them can't be picked: they answer something else. */
  busy?: boolean;
}) {
  const listId = useId();
  const optionId = (key: string) => `${listId}-${key.replace(/[^\w-]/g, "_")}`;
  // The current option: the one moved to for this query, else the first.
  const [moved, setMoved] = useState<{ key: string; query: string } | null>(null);
  const currentKey =
    moved && moved.query === query && options.some((o) => o.key === moved.key)
      ? moved.key
      : (options[0]?.key ?? null);
  const current = options.findIndex((o) => o.key === currentKey);

  useEffect(() => {
    if (!currentKey) return;
    scrollWithin(document.getElementById(optionId(currentKey)), { block: "nearest" });
    // optionId is derived from listId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentKey]);

  const tellCurrent = useEffectEvent((key: string | null) => onCurrent?.(key));
  useEffect(() => tellCurrent(currentKey), [currentKey]);

  const move = (by: 1 | -1) => {
    if (!options.length) return;
    const next = options[(current + by + options.length) % options.length]!;
    setMoved({ key: next.key, query });
  };
  const choose = (option: SearchOption | undefined) => {
    if (option && !option.disabled && !busy) onChoose(option.key);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon"
        />
        <input
          role="combobox"
          aria-label={label}
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={currentKey ? optionId(currentKey) : undefined}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              move(e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(options[current]);
            }
          }}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          className="h-9 w-full rounded-md border border-line-strong bg-paper pr-3 pl-8 text-sm text-ink outline-none placeholder:text-faint focus:border-cta focus:shadow-[0_0_0_3px_var(--focus-halo)]"
        />
      </div>
      {filter}
      <ul
        id={listId}
        role="listbox"
        aria-label={label}
        aria-busy={busy || undefined}
        className="scroll-quiet max-h-80 overflow-y-auto empty:hidden"
      >
        {options.map((option, i) => (
          <li
            key={option.key}
            id={optionId(option.key)}
            role="option"
            aria-selected={i === current}
            aria-disabled={option.disabled || undefined}
            data-current={i === current || undefined}
            // The keyboard stays in the field.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => {
              if (!onCurrent && i !== current) setMoved({ key: option.key, query });
            }}
            onClick={() => (onCurrent ? setMoved({ key: option.key, query }) : choose(option))}
            onDoubleClick={() => onCurrent && choose(option)}
            className={clsx(
              "flex min-h-9 cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 text-sm select-none",
              option.disabled ? "cursor-default text-faint" : "text-ink",
              i === current && "bg-surface",
            )}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{option.label}</span>
              {option.detail ? (
                <span
                  className={clsx(
                    "block truncate text-xs",
                    option.disabled ? "text-faint" : "text-muted",
                  )}
                >
                  {option.detail}
                </span>
              ) : null}
            </span>
            {option.aside ? (
              <span className="shrink-0 text-xs text-muted">{option.aside}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {options.length === 0 ? (
        <p role="status" className="px-2.5 py-2 text-sm text-muted">
          {busy ? "Searching…" : empty}
        </p>
      ) : null}
    </div>
  );
}
