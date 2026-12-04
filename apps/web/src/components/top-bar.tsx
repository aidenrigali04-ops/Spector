"use client";

import type { Mode } from "@spector/core";
import { clsx } from "clsx";
import { Briefcase, GraduationCap, Menu, PanelRight, PanelRightClose } from "lucide-react";

/**
 * Top bar (UI-PLAN.md §3): only what applies to the whole conversation. Left: where you are.
 * Right: Learn/Work and the panel toggle. Per-message controls live in the prompt pill.
 */
export function TopBar({
  trail,
  mode,
  onModeChange,
  panelOpen,
  onTogglePanel,
  onOpenMenu,
}: {
  trail: string[];
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onOpenMenu: () => void;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-3 px-3 md:px-6">
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2 md:hidden"
        >
          <Menu className="size-5" />
        </button>
        <nav aria-label="Breadcrumb" className="min-w-0">
          <ol className="flex min-w-0 items-center gap-1.5 text-sm">
            {trail.map((t, i) => (
              <li key={`${t}-${i}`} className={clsx("truncate", i === trail.length - 1 ? "font-medium" : "text-muted")}>
                {i > 0 ? <span aria-hidden className="mr-1.5 text-muted">/</span> : null}
                {t}
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <div role="radiogroup" aria-label="Mode" className="flex rounded-full border border-border bg-surface p-0.5">
          {(
            [
              { id: "learn", label: "Learn", Icon: GraduationCap, hint: "Coaches you to the answer" },
              { id: "work", label: "Work", Icon: Briefcase, hint: "Gives you the answer" },
            ] as const
          ).map(({ id, label, Icon, hint }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              title={hint}
              onClick={() => onModeChange(id)}
              className={clsx(
                "flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent",
                mode === id ? "bg-text text-bg" : "text-muted hover:text-text",
              )}
            >
              <Icon aria-hidden className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onTogglePanel}
          aria-pressed={panelOpen}
          aria-label={panelOpen ? "Close verification panel (⌘.)" : "Open verification panel (⌘.)"}
          title="Verification panel (⌘.)"
          className="flex size-10 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-text"
        >
          {panelOpen ? <PanelRightClose className="size-5" /> : <PanelRight className="size-5" />}
        </button>
      </div>
    </header>
  );
}
