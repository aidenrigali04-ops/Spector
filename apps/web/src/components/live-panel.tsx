"use client";

import { clsx } from "clsx";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export const PANEL_MIN = 360;
export const PANEL_TITLE_ID = "live-panel-title";
export const PANEL_DEFAULT_SHARE = 0.45;
const PANEL_MAX_SHARE = 0.6;

/**
 * The right-hand panel frame (UI-PLAN.md §3): split view at 1280px and up (drag the edge to
 * resize), a slide-over on tablets, and a bottom sheet on phones. Esc closes it.
 */
export function LivePanel({
  open,
  title,
  onClose,
  width,
  onWidthChange,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  /** Width in px for the split view; 0 means the default share of the window. */
  width: number;
  onWidthChange: (px: number) => void;
  children: React.ReactNode;
}) {
  const [tall, setTall] = useState(false);
  const dragging = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const max = window.innerWidth * PANEL_MAX_SHARE;
    onWidthChange(Math.round(Math.min(max, Math.max(PANEL_MIN, window.innerWidth - e.clientX))));
  };
  const nudge = (e: React.KeyboardEvent) => {
    const current = width || window.innerWidth * PANEL_DEFAULT_SHARE;
    const step = e.shiftKey ? 64 : 16;
    const max = window.innerWidth * PANEL_MAX_SHARE;
    if (e.key === "ArrowLeft") onWidthChange(Math.min(max, current + step));
    if (e.key === "ArrowRight") onWidthChange(Math.max(PANEL_MIN, current - step));
  };

  return (
    <aside
      aria-label={title}
      style={{ "--panel-w": width ? `${width}px` : `${PANEL_DEFAULT_SHARE * 100}vw` } as React.CSSProperties}
      className={clsx(
        "fixed z-40 flex flex-col bg-surface",
        // Phone: bottom sheet.
        "inset-x-0 bottom-0 rounded-t-[20px] border-t border-border shadow-[0_-8px_32px_rgb(0_0_0/0.12)]",
        tall ? "h-[92dvh]" : "h-[45dvh]",
        // Tablet: slide-over from the right.
        "md:inset-y-0 md:right-0 md:left-auto md:h-auto md:w-[min(480px,92vw)] md:rounded-none md:border-t-0 md:border-l md:shadow-xl",
        // Desktop: part of the split view.
        "xl:relative xl:inset-auto xl:z-auto xl:w-[var(--panel-w)] xl:min-w-[360px] xl:max-w-[60vw] xl:shrink-0 xl:shadow-none",
      )}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={drag}
        onPointerUp={() => (dragging.current = false)}
        onKeyDown={nudge}
        className="absolute inset-y-0 -left-1 hidden w-2 cursor-col-resize focus-visible:bg-accent/30 focus-visible:outline-none xl:block hover:bg-accent/20"
      />
      <button
        type="button"
        onClick={() => setTall((t) => !t)}
        aria-label={tall ? "Shrink panel" : "Expand panel"}
        className="mx-auto mt-2 flex h-6 w-16 items-center justify-center md:hidden"
      >
        <span aria-hidden className="h-1 w-10 rounded-full bg-border" />
      </button>
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 pr-3 pl-5">
        {/* Focusable so focus can land here when a check starts (never left on <body>). */}
        <h2
          id={PANEL_TITLE_ID}
          tabIndex={-1}
          className="truncate rounded-[6px] text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
        >
          <X className="size-4" />
        </button>
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </aside>
  );
}
