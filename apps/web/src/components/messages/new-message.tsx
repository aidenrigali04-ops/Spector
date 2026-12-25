"use client";

import { fold } from "@spector/core";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, Dialog } from "@/components/ui";
import { cn } from "@/lib/cn";
import { scrollWithin } from "@/lib/scroll-within";
import type { Person } from "@/server/messages/panels";
import { openDirect } from "@/server/messages/people-actions";
import { PresenceDot, usePersonState } from "./presence";
import { offline } from "./use-messages";

/** The most people a group message is to, you aside. */
const MOST = 8;

export interface NewMessageProps {
  /** Everyone in the firm, you among them. */
  people: Person[];
  me: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Whom a new message is to: a colleague, two to eight of them for a group, or yourself for a note. It opens the
 * conversation there already is with them, or a new one.
 */
export function NewMessage({ open, onOpenChange, ...props }: NewMessageProps) {
  return open ? <To {...props} onClose={() => onOpenChange(false)} /> : null;
}

function To({ people, me, onClose }: Pick<NewMessageProps, "people" | "me"> & { onClose: () => void }) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** The message whose tools had the keyboard: they're hidden by the time this closes. */
  const message = useRef<HTMLElement | null>(null);
  const id = useId();
  const [chosen, setChosen] = useState<Person[]>([]);
  const [query, setQuery] = useState("");
  /** The one Enter picks. None until something is typed, or an arrow key goes to one. */
  const [at, setAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const full = chosen.length >= MOST;
  const words = fold(query.trim());
  // A note to yourself is to nobody else.
  const offered = people.filter(
    (p) => !chosen.some((c) => c.id === p.id || c.id === me) && (p.id !== me || !chosen.length) && !full && (fold(p.label).includes(words) || (p.hint && fold(p.hint).includes(words))),
  );
  const active = at === null ? (words ? 0 : null) : Math.min(at, offered.length - 1);
  const pick = (p: Person) => {
    setChosen((c) => [...c, p]);
    setQuery("");
    setAt(null);
    setProblem(null);
    field.current?.focus();
  };
  const drop = (p: Person) => {
    setChosen((c) => c.filter((x) => x.id !== p.id));
    field.current?.focus();
  };
  const go = async () => {
    if (!chosen.length) return;
    setBusy(true);
    const r = await openDirect(chosen.filter((p) => p.id !== me).map((p) => p.id)).catch(offline("The conversation wasn't opened."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    router.push(`/messages/${r.data}`);
    // The sidebar has it from now on.
    router.refresh();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!offered.length) return;
      const next = active === null ? (e.key === "ArrowDown" ? 0 : offered.length - 1) : (active + (e.key === "ArrowDown" ? 1 : -1) + offered.length) % offered.length;
      setAt(next);
      scrollWithin(list.current?.children[next] as HTMLElement | undefined, { block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      const p = active === null ? undefined : offered[active];
      if (p) pick(p);
      else if (!words) void go();
    } else if (e.key === "Backspace" && !query && chosen.length) {
      e.preventDefault();
      drop(chosen.at(-1)!);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        message.current = document.activeElement?.closest<HTMLElement>("[data-message-id]") ?? null;
        field.current?.focus();
      }}
      onCloseAutoFocus={(e) => {
        if (!message.current?.isConnected) return;
        e.preventDefault();
        message.current.focus({ preventScroll: true });
      }}
      title="New message"
      description="Choose a colleague, or several for a group. Choose yourself to keep a note."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!chosen.length} onClick={() => void go()}>
            Open conversation
          </Button>
        </>
      }
    >
      <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-line-strong bg-paper px-2 py-1 shadow-xs focus-within:border-cta-line">
        <span aria-hidden className="pr-1 text-sm text-muted">
          To:
        </span>
        {chosen.map((p) => (
          <span key={p.id} className="inline-flex h-6 max-w-full items-center gap-1 rounded-full border border-line bg-surface pr-1 pl-2 text-sm text-ink">
            <span className="truncate">{p.label}</span>
            <button type="button" aria-label={`Remove ${p.label}`} onClick={() => drop(p)} className="inline-flex size-4 items-center justify-center rounded-full text-icon outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring">
              <X aria-hidden className="size-3" />
            </button>
          </span>
        ))}
        <input
          ref={field}
          role="combobox"
          aria-label="To"
          aria-autocomplete="list"
          aria-expanded={offered.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={active !== null && offered[active] ? `${id}-${offered[active].id}` : undefined}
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
      <div className="-mx-2 mt-2 h-64 overflow-y-auto">
        <ul ref={list} id={`${id}-list`} role="listbox" aria-label="People">
          {offered.map((p, i) => (
            <Option key={p.id} id={`${id}-${p.id}`} person={p} me={me} active={i === active} onPick={() => pick(p)} />
          ))}
        </ul>
        {offered.length ? null : (
          <p role="status" className="px-2 py-1 text-sm text-muted">
            {full ? "A group message can have up to nine people, you included." : chosen.some((c) => c.id === me) ? "Only you will see it." : words ? "No one in the firm matches." : "Everyone in the firm is in it."}
          </p>
        )}
      </div>
      {problem ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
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
