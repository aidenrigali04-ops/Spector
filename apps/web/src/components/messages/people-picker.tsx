"use client";

import { fold } from "@spector/core";
import { X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { Avatar } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { Person } from "@/server/messages/panels";
import { PresenceDot, usePersonState } from "./presence";

export interface PeoplePickerProps {
  /** Who can be picked, in the order they're offered. Whoever is chosen already isn't offered again. */
  people: Person[];
  chosen: Person[];
  onChange: (chosen: Person[]) => void;
  me: string;
  label: string;
  /** Before the names, in the field. */
  lead?: string;
  /** What it says while it has nobody to offer. */
  nobody: (typed: boolean) => string;
  /** Enter, with nothing typed. */
  onEnter?: () => void;
  /** Offers people once something is typed, and not before. */
  quiet?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/** Picks colleagues by name or email. Those chosen stand in the field, and Backspace takes the last one back. */
export function PeoplePicker({ people, chosen, onChange, me, label, lead, nobody, onEnter, quiet = false, ref }: PeoplePickerProps) {
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  const [query, setQuery] = useState("");
  /** The one Enter picks. None until something is typed, or an arrow key goes to one. */
  const [at, setAt] = useState<number | null>(null);

  const words = fold(query.trim());
  const offered = people.filter((p) => !chosen.some((c) => c.id === p.id) && (fold(p.label).includes(words) || (p.hint && fold(p.hint).includes(words))));
  const active = at === null ? (words ? 0 : null) : Math.min(at, offered.length - 1);
  const shown = !quiet || Boolean(words);
  const change = (next: Person[]) => {
    onChange(next);
    setQuery("");
    setAt(null);
    field.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!offered.length || !shown) return;
      const next = active === null ? (e.key === "ArrowDown" ? 0 : offered.length - 1) : (active + (e.key === "ArrowDown" ? 1 : -1) + offered.length) % offered.length;
      setAt(next);
      scrollWithin(list.current?.children[next] as HTMLElement | undefined, { block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const p = active === null ? undefined : offered[active];
      if (p) change([...chosen, p]);
      else if (!words) onEnter?.();
    } else if (e.key === "Backspace" && !query && chosen.length) {
      e.preventDefault();
      change(chosen.slice(0, -1));
    }
  };
  return (
    <>
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-line-strong bg-paper px-2 py-1 shadow-xs focus-within:border-cta-line">
        {lead ? (
          <span aria-hidden className="pr-1 text-sm text-muted">
            {lead}
          </span>
        ) : null}
        {chosen.map((p) => (
          <span key={p.id} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full border border-line bg-surface pr-1 pl-2 text-sm text-ink">
            <span className="truncate">{p.label}</span>
            <button type="button" aria-label={`Remove ${p.label}`} onClick={() => change(chosen.filter((x) => x.id !== p.id))} className="inline-flex size-4 items-center justify-center rounded-full text-icon outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
              <X aria-hidden className="size-3" />
            </button>
          </span>
        ))}
        <input
          ref={(el) => {
            field.current = el;
            if (typeof ref === "function") return ref(el);
            if (ref) ref.current = el;
          }}
          role="combobox"
          aria-label={label}
          aria-autocomplete="list"
          aria-expanded={shown && offered.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={shown && active !== null && offered[active] ? `${id}-${offered[active].id}` : undefined}
          autoComplete="off"
          placeholder={chosen.length ? "" : "Name or email"}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(null);
          }}
          onKeyDown={onKeyDown}
          className="h-6 min-w-24 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-faint sm:text-sm"
        />
      </div>
      <div className={cn("-mx-2 overflow-y-auto", quiet ? shown && "mt-1 max-h-40" : "mt-2 h-64")}>
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label="People">
          {shown ? offered.map((p, i) => <Option key={p.id} id={`${id}-${p.id}`} person={p} me={me} active={i === active} onPick={() => change([...chosen, p])} />) : null}
        </ul>
        {offered.length || !shown ? null : (
          <p role="status" className="px-2 py-1 text-sm text-muted">
            {nobody(Boolean(words))}
          </p>
        )}
      </div>
    </>
  );
}

function Option({ id, person: p, me, active, onPick }: { id: string; person: Person; me: string; active: boolean; onPick: () => void }) {
  const { state, emoji } = usePersonState(p.id);
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      // Pressed, not clicked: the field keeps the keyboard.
      onMouseDown={(e) => {
        e.preventDefault();
        onPick();
      }}
      className={cn("flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-ink hover:bg-surface", active && "bg-surface")}
    >
      <Avatar name={p.label} size="sm" />
      <span className="truncate font-medium">{p.label}</span>
      {p.id === me ? <span className="shrink-0 text-muted">you</span> : <PresenceDot state={state} />}
      {emoji ? <span aria-hidden>{emoji}</span> : null}
      {p.hint ? <span className="truncate text-muted">{p.hint}</span> : null}
    </li>
  );
}
