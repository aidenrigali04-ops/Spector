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

/** A matter the person may read, found by name, number or client. */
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
