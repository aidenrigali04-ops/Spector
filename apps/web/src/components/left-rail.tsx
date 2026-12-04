"use client";

import { clsx } from "clsx";
import Image from "next/image";
import Link from "next/link";
import { FolderOpen, Library, PanelLeftClose, PanelLeftOpen, SquarePen, Users, type LucideIcon } from "lucide-react";

interface NavItem {
  label: string;
  Icon: LucideIcon;
  /** Shown instead of a dead click while the feature isn't built. */
  soon?: string;
  onSelect?: () => void;
  shortcut?: string;
}

/**
 * Left rail (UI-PLAN.md §3): 264px open, 64px collapsed (remembered), a drawer on phones.
 * Team Rooms appears only for members of an org workspace.
 */
export function LeftRail({
  collapsed,
  onToggle,
  mobileOpen,
  onMobileClose,
  onNewChat,
  inOrg = false,
}: {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
  onNewChat: () => void;
  inOrg?: boolean;
}) {
  const items: NavItem[] = [
    { label: "New chat", Icon: SquarePen, onSelect: onNewChat, shortcut: "⌘⇧O" },
    { label: "Courses & Matters", Icon: FolderOpen, soon: "Arrives with saved work" },
    { label: "Case Vault", Icon: Library, soon: "Arrives with saved work" },
    ...(inOrg ? [{ label: "Team Rooms", Icon: Users, soon: "Arrives with team workspaces" }] : []),
  ];
  const narrow = collapsed && !mobileOpen;

  return (
    <>
      {mobileOpen ? (
        <div aria-hidden className="fixed inset-0 z-40 bg-text/30 md:hidden" onClick={onMobileClose} />
      ) : null}
      <nav
        aria-label="Main"
        className={clsx(
          "flex shrink-0 flex-col gap-1 border-r border-rail-border p-3 text-rail-fg transition-[width] duration-200 [background:var(--rail-bg)]",
          mobileOpen ? "fixed inset-y-0 left-0 z-50 w-[264px] md:static" : "hidden md:flex",
          narrow ? "md:w-16 md:items-center" : "md:w-[264px]",
        )}
      >
        <div className={clsx("mb-4 flex h-9 items-center", narrow ? "justify-center" : "justify-between pl-2")}>
          {narrow ? null : (
            <Link href="/" className="flex items-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-accent">
              <Image src="/brand/spector-logo.png" alt="" width={28} height={28} priority className="size-7" />
              <span className="text-[17px] font-semibold tracking-tight">Spector</span>
            </Link>
          )}
          <button
            type="button"
            onClick={mobileOpen ? onMobileClose : onToggle}
            aria-label={narrow ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!narrow}
            className="flex size-9 items-center justify-center rounded-lg text-rail-muted hover:bg-rail-hover hover:text-rail-fg"
          >
            {narrow ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        {items.map(({ label, Icon, soon, onSelect, shortcut }) => (
          <button
            key={label}
            type="button"
            onClick={soon ? undefined : onSelect}
            aria-disabled={soon ? true : undefined}
            title={narrow ? (soon ? `${label}: ${soon}` : label) : soon}
            className={clsx(
              "flex min-h-10 items-center gap-3 rounded-xl text-left text-sm focus-visible:outline-2 focus-visible:outline-accent",
              narrow ? "size-10 justify-center" : "w-full px-3 py-2",
              soon ? "cursor-default text-rail-muted" : "hover:bg-rail-hover",
            )}
          >
            <Icon aria-hidden className="size-4 shrink-0 text-rail-muted" />
            {narrow ? (
              <span className="sr-only">{label}</span>
            ) : (
              <>
                <span className="flex-1">{label}</span>
                {soon ? <span className="text-xs">Soon</span> : null}
                {shortcut ? <kbd className="font-sans text-xs text-rail-muted">{shortcut}</kbd> : null}
              </>
            )}
          </button>
        ))}

        {narrow ? null : (
          <section aria-labelledby="recent-heading" className="mt-6">
            <h2 id="recent-heading" className="px-3 text-xs font-medium text-rail-muted">
              Recent
            </h2>
            <p className="px-3 py-2 text-sm text-rail-muted">Your conversations will appear here.</p>
          </section>
        )}
      </nav>
    </>
  );
}
