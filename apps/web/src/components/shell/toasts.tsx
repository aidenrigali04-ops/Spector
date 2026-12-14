"use client";

import { useEffect, useState } from "react";
import { Kbd, ToastCard } from "../ui";

export interface Undo {
  /** Puts the change back; false if it couldn't, or what to say instead of `done` when it's partly so. */
  run: () => Promise<boolean | string>;
  /** What the toast says once it's undone: "Note restored". */
  done: string;
}

export interface Toast {
  id: number;
  text: string;
  tone?: "ok" | "info" | "danger";
  undo?: Undo;
  /** The undo is on its way. */
  undoing?: boolean;
}

/** How long a toast stays: a confirmation, and one that can still be undone. */
const SHOWN_MS = 4200;
const UNDO_MS = 5000;

/** Where a key press is someone typing, or choosing in a list or menu, rather than a shortcut. */
const busyTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  ((target instanceof HTMLElement && target.isContentEditable) ||
    target.closest(
      "input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='listbox'], [role='menu'], [role='dialog']",
    ) !== null);

/**
 * Quiet confirmations at the bottom of the screen. They never carry the only copy of anything
 * important. One that can be undone offers Undo, and Z, for 5 seconds; pointing at it or focusing
 * it holds it there.
 */
export function Toasts({
  toasts,
  onDismiss,
  onUndo,
}: {
  toasts: Toast[];
  onDismiss: (id: number) => void;
  onUndo: (toast: Toast) => void;
}) {
  // Z undoes the latest change that can still be undone, unless the keyboard is busy elsewhere.
  const latest = [...toasts].reverse().find((t) => t.undo);
  useEffect(() => {
    if (!latest) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== "z" ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.repeat ||
        e.defaultPrevented ||
        busyTarget(e.target)
      )
        return;
      e.preventDefault();
      onUndo(latest);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [latest, onUndo]);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[var(--z-toast)] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={onDismiss} onUndo={onUndo} />
      ))}
    </div>
  );
}

function ToastItem({
  toast,
  onDismiss,
  onUndo,
}: {
  toast: Toast;
  onDismiss: (id: number) => void;
  onUndo: (toast: Toast) => void;
}) {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = pointed || focused || toast.undoing;
  const { id, undo, text } = toast;

  // A new text (undone, or the undo failed) starts the clock again.
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(() => onDismiss(id), undo ? UNDO_MS : SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [held, id, undo, text, onDismiss]);

  return (
    <ToastCard
      tone={toast.tone}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      action={
        undo ? (
          <button
            type="button"
            aria-keyshortcuts="z"
            disabled={toast.undoing}
            onClick={() => onUndo(toast)}
            className="inline-flex h-7 items-center gap-1.5 rounded-sm px-1.5 font-medium text-cta-ink transition-colors hover:bg-cta-soft disabled:opacity-60"
          >
            Undo
            <span aria-hidden>
              <Kbd className="text-cta-ink">Z</Kbd>
            </span>
          </button>
        ) : undefined
      }
    >
      {text}
    </ToastCard>
  );
}
