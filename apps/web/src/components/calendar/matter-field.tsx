"use client";

import { Scale, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { floating, IconButton, Input } from "@/components/ui";
import { cn } from "@/lib/cn";

/** A matter found by the matter search: its name and its client's. */
export interface FoundMatter {
  id: string;
  name: string;
  clientName: string;
}

/**
 * A matter the person may read, found by name, number or client. A combobox: the arrow keys move through the
 * matters, Enter picks one (and never sends the form around it), Esc closes the list and nothing else.
 */
export function MatterField({
  matter,
  onChange,
  error,
  disabled = false,
}: {
  matter: FoundMatter | null;
  onChange: (m: FoundMatter | null) => void;
  error: string | null;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [result, setResult] = useState<{ search: string; matters: FoundMatter[] } | null>(null);
  const [open, setOpen] = useState(true);
  const [active, setActive] = useState(0);
  const list = useId();
  const errorId = useId();
  const box = useRef<HTMLInputElement>(null);
  const found = open && search.trim() && result?.search === search ? result.matters : null;
  const at = found?.length ? Math.min(active, found.length - 1) : -1;
  const optionId = (i: number) => `${list}-${i}`;

  const choose = (m: FoundMatter) => {
    onChange(m);
    setSearch("");
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!found?.length) return;
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((at + step + found.length) % found.length);
    } else if (e.key === "Enter") {
      // A search typed and not yet picked isn't a reason to save without the matter.
      if (!search.trim()) return;
      e.preventDefault();
      if (found && at >= 0) choose(found[at]!);
    } else if (e.key === "Escape" && found !== null) {
      // Closes the list only: the editor and quick create see a handled Esc and stay open.
      e.preventDefault();
      setOpen(false);
    }
  };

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
      <div>
      <div className="flex items-center gap-2 text-sm">
        <Scale aria-hidden className="size-4 shrink-0 text-icon" />
        <span className="min-w-0 flex-1 truncate text-ink">
          {matter.name} <span className="text-muted">· {matter.clientName}</span>
        </span>
        {disabled ? null : (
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
        )}
      </div>
      {error ? <p role="alert" className="mt-1 text-xs text-danger">{error}</p> : null}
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
          aria-autocomplete="list"
          aria-expanded={Boolean(found?.length)}
          aria-controls={list}
          aria-activedescendant={at >= 0 ? optionId(at) : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          // Its list, or "No matters match.", is showing: an Esc here is the field's (popovers check this).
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
      {error ? (
        <p id={errorId} className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : null}
      {found?.length === 0 ? (
        <p role="status" className={cn(floating, "absolute inset-x-0 top-full z-10 mt-1 px-3 py-2 text-xs text-muted")}>
          No matters match.
        </p>
      ) : null}
      {found?.length ? (
        <ul id={list} role="listbox" aria-label="Matters" className={cn(floating, "absolute inset-x-0 top-full z-10 mt-1 grid max-h-56 overflow-y-auto p-1")}>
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
              className={cn("grid cursor-pointer rounded-md px-2 py-1.5", i === at && "bg-surface")}
            >
              <span className="truncate text-sm text-ink">{m.name}</span>
              <span className="truncate text-xs text-muted">{m.clientName}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
