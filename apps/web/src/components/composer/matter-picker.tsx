"use client";

import { FOCUS_RING, MENU_ROW, Popover, Skeleton } from "@/components/ui";
import type { FilingTarget } from "@/lib/check-filing";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { BAR_CHIP } from "./mode-select";

/** The matters whose client's name or own name has every word typed, as listed. */
export function filterMatters(matters: readonly FilingTarget[], query: string): FilingTarget[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return matters.filter((m) => {
    const text = `${m.clientName} ${m.name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

type Found = { state: "loading" } | { state: "ready"; matters: FilingTarget[] } | { state: "failed" };

/**
 * "Client" on the composer: which client, and which of their matters, the chat is about. The chat is then filed on
 * that matter and its answers read the matter's facts and the firm's notes on the client. Type to narrow the list;
 * the arrows move, Enter picks, Esc closes. The list is read each time it opens.
 */
export function MatterPicker({
  load,
  open,
  onOpenChange,
  onPick,
  focusInput,
}: {
  load: () => Promise<FilingTarget[]>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (matter: FilingTarget) => void;
  focusInput: () => void;
}) {
  return (
    <Popover
      open={open}
      onOpenChange={onOpenChange}
      label="Choose a client's matter"
      side="top"
      className="w-80 max-w-[calc(100vw-2rem)]"
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        focusInput();
      }}
      trigger={
        <button type="button" aria-label="Client" className={cn(BAR_CHIP, "max-sm:size-9 max-sm:justify-center max-sm:px-0")}>
          <UserRound aria-hidden className="size-4" />
          <span className="max-sm:hidden">Client</span>
        </button>
      }
    >
      <MatterList
        load={load}
        onPick={(m) => {
          onPick(m);
          onOpenChange(false);
        }}
      />
    </Popover>
  );
}

function MatterList({ load, onPick }: { load: () => Promise<FilingTarget[]>; onPick: (m: FilingTarget) => void }) {
  const [found, setFound] = useState<Found>({ state: "loading" });
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  // Read as the list is shown (it is drawn only while open), and again on Try again.
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    load().then(
      (matters) => current && setFound({ state: "ready", matters }),
      () => current && setFound({ state: "failed" }),
    );
    return () => {
      current = false;
    };
    // `load` may be a new function on every render; the list is read once per attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  function readAgain() {
    setFound({ state: "loading" });
    setAttempt((n) => n + 1);
  }

  const shown = found.state === "ready" ? filterMatters(found.matters, query) : [];
  const at = Math.min(active, shown.length - 1);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && shown.length > 0) {
      e.preventDefault();
      const next = (at + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length;
      setActive(next);
      scrollWithin(list.current?.children[next] as HTMLElement | undefined ?? null, { block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const picked = shown[at];
      if (picked) onPick(picked);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        autoFocus
        role="combobox"
        aria-label="Find a client or matter"
        aria-expanded={shown.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown[at] ? `${listId}-${shown[at].id}` : undefined}
        placeholder="Find a client or matter"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        className="h-9 w-full rounded-md border border-line-strong bg-card px-3 text-sm text-ink outline-none placeholder:text-faint focus:border-ring"
      />
      {found.state === "loading" ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">Loading matters</span>
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : found.state === "failed" ? (
        <div role="alert" className="flex items-center justify-between gap-3 p-1 text-sm">
          <p>Couldn&apos;t load matters.</p>
          <button type="button" onClick={readAgain} className={cn("cursor-pointer rounded-sm font-medium text-cta-ink hover:underline", FOCUS_RING)}>
            Try again
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p className="p-1 text-sm text-muted">
          {found.matters.length === 0 ? "No matters yet. " : `No client or matter matches “${query.trim()}”. `}
          <Link href="/matters" className={cn("rounded-sm font-medium text-cta-ink hover:underline", FOCUS_RING)}>
            Open Matters
          </Link>
        </p>
      ) : null}
      <ul ref={list} id={listId} role="listbox" aria-label="Matters" className="scroll-quiet max-h-64 overflow-y-auto empty:hidden">
        {shown.map((m, i) => (
          <li
            key={m.id}
            id={`${listId}-${m.id}`}
            role="option"
            aria-selected={i === at}
            onPointerMove={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(m)}
            className={cn(
              MENU_ROW,
              "cursor-pointer flex-col gap-0",
              i === at && "bg-surface outline-2 -outline-offset-2 outline-transparent outline-solid forced-colors:outline-[Highlight]",
            )}
          >
            <span className="text-sm font-medium">{m.clientName}</span>
            <span className="text-xs text-muted">{m.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
