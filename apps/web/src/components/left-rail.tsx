import { FolderOpen, Library, PanelLeft, SquarePen, Users } from "lucide-react";

const NAV = [
  { label: "New chat", Icon: SquarePen },
  { label: "Case Vault", Icon: Library },
  { label: "Team Rooms", Icon: Users },
  { label: "Courses & Matters", Icon: FolderOpen },
] as const;

/** Collapsible left rail (product doc → Layout). Collapsed state and recents arrive with Phase 3. */
export function LeftRail() {
  return (
    <nav aria-label="Main" className="hidden w-64 shrink-0 flex-col gap-1 border-r border-border bg-surface-2/60 p-3 md:flex">
      <div className="mb-4 flex items-center justify-between px-2 pt-1">
        <span className="font-serif text-lg font-semibold tracking-tight">Spector</span>
        <button type="button" aria-label="Collapse sidebar" className="rounded-lg p-1.5 text-muted hover:bg-surface">
          <PanelLeft className="size-4" />
        </button>
      </div>
      {NAV.map(({ label, Icon }) => (
        <button
          key={label}
          type="button"
          className="flex items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-text hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Icon aria-hidden className="size-4 text-muted" />
          {label}
        </button>
      ))}
      <p className="mt-6 px-3 text-xs font-medium uppercase tracking-wide text-muted">Recent</p>
      <p className="px-3 py-2 text-sm text-muted">Your conversations will appear here.</p>
    </nav>
  );
}
