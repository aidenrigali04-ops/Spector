"use client";

import { normalizeSearch } from "@spector/core";
import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** How long typing must pause before the results follow it. */
const SEARCH_DELAY = 250;

/**
 * The desk's search, as Docs' is: the results follow as you type, after a short pause; Enter searches at once,
 * Escape clears, and "/" comes here from anywhere outside a field.
 */
export function DeskSearch({ value, onSearch }: { value: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value);
  // What this box last sent and was last given: a change it didn't send (Back, Clear filters) shows in it.
  const [sent, setSent] = useState(value);
  const [given, setGiven] = useState(value);
  if (value !== given) {
    setGiven(value);
    if (normalizeSearch(value) !== normalizeSearch(sent)) {
      setSent(value);
      setText(value);
    }
  }
  const timer = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']")) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = (q: string) => {
    window.clearTimeout(timer.current);
    if (normalizeSearch(q) === normalizeSearch(sent)) return;
    setSent(q);
    onSearch(q);
  };
  // The pause after typing ends on the desk as it is then, not as it was when the key was pressed.
  const latest = useRef(send);
  useEffect(() => {
    latest.current = send;
  });
  const empty = () => {
    setText("");
    send("");
  };

  return (
    <div role="search" className="relative mx-auto w-full max-w-[560px] min-w-0 max-md:order-last max-md:max-w-none">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-icon" />
      <input
        ref={input}
        type="search"
        aria-label="Search agreements, clients and matters"
        placeholder="Search agreements, clients, matters"
        value={text}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          const q = e.target.value;
          setText(q);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => latest.current(q), SEARCH_DELAY);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") send(text);
          else if (e.key === "Escape" && text) {
            e.preventDefault();
            e.stopPropagation();
            empty();
          }
        }}
        className="h-10 w-full rounded-lg border border-transparent bg-surface pr-10 pl-10 text-sm text-ink transition-[background-color,border-color,box-shadow] duration-[var(--dur-fast)] outline-none placeholder:text-muted hover:bg-surface-strong focus-visible:border-cta focus-visible:bg-paper focus-visible:shadow-focus max-sm:text-[16px] [&::-webkit-search-cancel-button]:appearance-none"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            empty();
            input.current?.focus();
          }}
          className="absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-icon hover:bg-surface-strong hover:text-ink"
        >
          <X aria-hidden className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
