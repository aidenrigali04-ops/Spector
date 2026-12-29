"use client";

import { clsx } from "clsx";
import { X } from "lucide-react";
import { useId, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { SpectorMark } from "../brand/logos";
import { IconButton } from "../ui";

/*
 * What Spector's panels beside a document share (Slice 8): the frame, over the page as a dialog where there's no room
 * beside it, and Escape to close it. Closed, a panel is kept as it was.
 */

export const PANEL_WIDTH = 380;

export function SpectorPanel({
  panel,
  title,
  about,
  modal,
  hidden,
  closeLabel,
  closeShortcut,
  closes,
  onClose,
  actions,
  children,
}: {
  panel: Ref<HTMLElement>;
  title: string;
  /** Said smaller, after the title. */
  about?: string;
  modal: boolean;
  hidden: boolean;
  closeLabel: string;
  closeShortcut?: string;
  /** Another key that closes it: the one that opens it. */
  closes?: (e: globalThis.KeyboardEvent) => boolean;
  onClose: () => void;
  /** Before Close. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const heading = useId();
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-labelledby={heading}
      hidden={hidden}
      role={modal ? "dialog" : undefined}
      aria-modal={modal || undefined}
      onKeyDown={(e) => {
        // Escape while writing in another script only gives up the word.
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape" || closes?.(e.nativeEvent)) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        } else if (e.key === "Tab" && modal) keepInside(e);
      }}
      style={modal ? undefined : { width: PANEL_WIDTH }}
      className={clsx(
        "flex min-h-0 shrink-0 flex-col border-line bg-paper outline-none",
        modal ? "fixed inset-0 z-[var(--z-modal)]" : "border-l",
        // `hidden` alone loses to `flex`.
        hidden && "hidden",
      )}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-2 pl-4">
        <SpectorMark size={18} />
        <h2 id={heading} className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
          {title}
          {about ? <span className="text-xs font-normal text-muted"> {about}</span> : null}
        </h2>
        {actions}
        <IconButton label={closeLabel} shortcut={closeShortcut} variant="ghost" onClick={onClose}>
          <X aria-hidden />
        </IconButton>
      </header>
      {children}
    </aside>
  );
}

/** Covering the page, the panel keeps Tab in itself. */
function keepInside(e: KeyboardEvent<HTMLElement>) {
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), a[href], input:not(:disabled), textarea")];
  const [first, end] = [stops[0], stops.at(-1)];
  const now = document.activeElement;
  if (e.shiftKey ? now !== first && now !== e.currentTarget : now !== end) return;
  e.preventDefault();
  (e.shiftKey ? end : first)?.focus();
}
