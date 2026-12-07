"use client";

import { ToastCard } from "../ui";

export interface Toast {
  id: number;
  text: string;
  tone?: "ok" | "info" | "danger";
}

/** Quiet confirmations at the bottom of the screen. They never carry the only copy of anything important. */
export function Toasts({ toasts }: { toasts: Toast[] }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-5 z-[var(--z-toast)] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} tone={t.tone}>
          {t.text}
        </ToastCard>
      ))}
    </div>
  );
}
