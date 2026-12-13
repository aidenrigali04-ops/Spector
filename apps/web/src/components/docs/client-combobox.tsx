"use client";

import { scrollWithin } from "@/lib/scroll-within";
import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { PickableClient } from "@/server/crm/clients";
import { Avatar, floating, Input, Monogram, Spinner } from "../ui";

/** A client, as a filing or a filter names it. */
export interface PickedClient {
  id: string;
  name: string;
}

/** How long typing rests before the list searches. */
const SEARCH_DELAY = 150;

type Found =
  | { state: "idle" }
  | { state: "searching" }
  | { state: "found"; clients: PickableClient[] }
  | { state: "failed" };

/** Searches the firm's clients by part of a name, email, phone or matter number. Each answer is for the latest words only. */
function useClientSearch() {
  const [found, setFound] = useState<Found>({ state: "idle" });
  const asked = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(
    () => () => {
      asked.current += 1;
      window.clearTimeout(timer.current);
    },
    [],
  );
  const search = useCallback((q: string, delay = SEARCH_DELAY) => {
    const ask = ++asked.current;
    setFound((f) => (f.state === "found" ? f : { state: "searching" }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const res = await fetch("/api/crm/clients/search", {
          method: "POST",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ q }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const { clients } = (await res.json()) as { clients: PickableClient[] };
        if (ask === asked.current) setFound({ state: "found", clients });
      } catch {
        if (ask === asked.current) setFound({ state: "failed" });
      }
    }, delay);
  }, []);
  return { found, search };
}

const describe = (c: PickableClient) => {
  const kind = c.kind === "person" ? "Person" : "Organization";
  if (!c.numbers.length) return kind;
  const shown = c.numbers.slice(0, 3).join(", ");
  return `${kind} · ${shown}${c.numbers.length > 3 ? "…" : ""}`;
};

/**
 * Picks one of the firm's clients by typing part of its name, email, phone or a matter number: a
 * combobox, where the arrows move through the matches, Enter picks one and Esc closes the list.
 * Inline (in a popover), the list sits under the field and shows the first clients at once.
 */
export function ClientCombobox({
  id,
  label,
  describedBy,
  invalid,
  picked,
  onPick,
  autoFocus,
  inline = false,
  extra,
  inputRef,
}: {
  /** The field's id, when a visible label names it. */
  id?: string;
  /** Its name, when nothing visible labels it. */
  label?: string;
  describedBy?: string;
  invalid?: boolean;
  picked: PickedClient | null;
  /** A pick, or null once what's typed no longer names the picked client. */
  onPick: (client: PickedClient | null) => void;
  autoFocus?: boolean;
  inline?: boolean;
  /** An option before the clients, such as "All clients". */
  extra?: { label: string; onChoose: () => void };
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const listId = useId();
  const [text, setText] = useState(picked?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { found, search } = useClientSearch();

  // A client picked from outside (a filing read from the address, or remembered) shows its name.
  const [shown, setShown] = useState(picked ? `${picked.id}|${picked.name}` : "");
  const pickedKey = picked ? `${picked.id}|${picked.name}` : "";
  if (pickedKey !== shown) {
    setShown(pickedKey);
    if (picked) setText(picked.name);
  }

  // Inline, the list is the point: it shows the first clients before anything is typed.
  useEffect(() => {
    if (inline) search("", 0);
  }, [inline, search]);

  // New matches start from the first.
  const [answered, setAnswered] = useState(found);
  if (found !== answered) {
    setAnswered(found);
    setActive(0);
  }

  const clients = found.state === "found" ? found.clients : [];
  const options = [
    ...(extra ? [{ kind: "extra" as const }] : []),
    ...clients.map((c) => ({ kind: "client" as const, client: c })),
  ];
  const expanded = inline || (open && found.state !== "idle");
  const optionId = (i: number) => `${listId}-${i}`;
  const activeId = expanded && options[active] ? optionId(active) : undefined;

  useEffect(() => {
    if (activeId) scrollWithin(document.getElementById(activeId), { block: "nearest" });
  }, [activeId]);

  const choose = (i: number) => {
    const option = options[i];
    if (!option) return;
    if (option.kind === "extra") {
      extra?.onChoose();
      return;
    }
    setText(option.client.name);
    setOpen(false);
    onPick({ id: option.client.id, name: option.client.name });
  };

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={id}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        value={text}
        placeholder="Search the firm's clients"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        leading={picked ? <PickedMark name={picked.name} /> : <Search aria-hidden />}
        trailing={
          found.state === "searching" && expanded ? (
            <Spinner className="size-3.5 text-icon" />
          ) : undefined
        }
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          if (picked) onPick(null);
          search(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!expanded) {
              setOpen(true);
              if (found.state === "idle") search(text, 0);
              return;
            }
            if (!options.length) return;
            setActive((i) =>
              e.key === "ArrowDown" ? Math.min(options.length - 1, i + 1) : Math.max(0, i - 1),
            );
          } else if (e.key === "Enter" && expanded && options[active]) {
            // Picks the match instead of sending the form.
            e.preventDefault();
            choose(active);
          } else if (e.key === "Escape" && expanded && !inline) {
            // Closes the list, not the dialog around it.
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label="Clients"
        hidden={!expanded}
        className={clsx(
          inline
            ? "scroll-quiet mt-2 max-h-72 overflow-y-auto"
            : clsx(floating, "absolute inset-x-0 top-full z-10 mt-1 max-h-72 overflow-y-auto"),
        )}
      >
        {options.map((option, i) => (
          <li
            key={option.kind === "extra" ? "extra" : option.client.id}
            id={optionId(i)}
            role="option"
            aria-selected={i === active}
            // Keeps the keyboard in the field while the pointer picks.
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => choose(i)}
            className={clsx(
              "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5",
              i === active && "bg-surface",
            )}
          >
            {option.kind === "extra" ? (
              <span className="text-sm text-ink">{extra?.label}</span>
            ) : (
              <>
                {option.client.kind === "person" ? (
                  <Avatar name={option.client.name} size="xs" className="size-5! text-2xs! tracking-tight" />
                ) : (
                  <Monogram name={option.client.name} />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm text-ink">{option.client.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {describe(option.client)}
                  </span>
                </span>
              </>
            )}
          </li>
        ))}
        {found.state === "found" && !clients.length ? (
          <li role="presentation" className="px-2 py-1.5 text-sm text-muted">
            {text.trim() ? "No clients match. Check the spelling." : "The firm has no clients yet."}
          </li>
        ) : null}
        {found.state === "searching" && !options.length ? (
          <li role="presentation" className="px-2 py-1.5 text-sm text-muted">
            Searching…
          </li>
        ) : null}
        {found.state === "failed" ? (
          <li role="presentation" className="px-2 py-1.5 text-sm text-danger">
            Couldn&apos;t search the clients. Check your connection and type again.
          </li>
        ) : null}
      </ul>
    </div>
  );
}

function PickedMark({ name }: { name: string }) {
  return <Monogram name={name} className="size-4! text-2xs! tracking-tight" />;
}
