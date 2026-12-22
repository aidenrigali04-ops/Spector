"use client";

import { Menu, PanelRight, PanelRightClose } from "lucide-react";
import { Suspense } from "react";
import { TimerControl } from "../billing/timer-control";
import { CrmNavHere } from "../crm/crm-nav";
import { IconButton } from "../ui";
import { useShell } from "./shell-context";
import { TOP_BAR_ACTIONS, TOP_BAR_CRUMBS } from "./top-bar-crumbs";

/**
 * Only what applies to the whole page. Left: a record, the way back to its list (TopBarCrumbs); the
 * Clients pages, their switcher; other pages carry their own heading. Right: the preview toggle.
 */
export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { preview, togglePreview, previewAvailable } = useShell();

  return (
    <header className="flex h-[var(--topbar-h)] shrink-0 items-center gap-2 border-b border-line px-2 md:px-4">
      <IconButton label="Open menu" className="md:hidden" onClick={onOpenMenu}>
        <Menu />
      </IconButton>

      <Suspense fallback={null}>
        <CrmNavHere />
      </Suspense>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol id={TOP_BAR_CRUMBS} className="flex min-w-0 items-center gap-1.5 text-sm" />
      </nav>

      <div id={TOP_BAR_ACTIONS} className="flex shrink-0 items-center gap-1">
        {/* The timer (M5): everyone who records time; nothing for staff. */}
        <TimerControl />
        {previewAvailable ? (
          <IconButton
            label={preview.open ? "Close preview" : "Open preview"}
            shortcut="⌘."
            aria-pressed={preview.open}
            onClick={togglePreview}
          >
            {preview.open ? <PanelRightClose /> : <PanelRight />}
          </IconButton>
        ) : null}
      </div>
    </header>
  );
}
