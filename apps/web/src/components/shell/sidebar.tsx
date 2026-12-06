"use client";

import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FOCUS_RING } from "@/components/ui/scope";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import type { RecentCheck } from "@/lib/check-session";
import { MODE_LABELS } from "@spector/core";
import { PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import Image from "next/image";
import { useId, type ReactNode } from "react";

export interface SidebarProps {
  /** This session's checks, newest first (`useCheckSession().recent`). */
  recent: RecentCheck[];
  /** The run on screen, marked as current in the list. */
  activeId: string | null;
  /** Back to an empty chat. */
  onNewCheck: () => void;
  /** Show one of the recent checks. */
  onOpenRecent: (id: string) => void;
}

export const SIDEBAR_WIDTH = 256;
export const SIDEBAR_COLLAPSED_WIDTH = 64;

function startedTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * The sidebar, and nothing else: the mark and name, "New check", and "Recent" (this session's checks).
 * `collapsed` shows the mark and a New check icon only. `action` is the button at the top right: the
 * collapse toggle in the rail, the close button in the drawer.
 */
export function Sidebar({
  recent,
  activeId,
  onNewCheck,
  onOpenRecent,
  collapsed = false,
  action,
  className,
}: SidebarProps & { collapsed?: boolean; action?: ReactNode; className?: string }) {
  const recentId = useId();
  return (
    <nav aria-label="Spector" className={cn("flex h-full min-h-0 flex-col gap-2 bg-card", className)}>
      <div className={cn("flex shrink-0 items-center gap-2 px-3", collapsed ? "flex-col gap-3 pt-3" : "h-14 justify-between")}>
        <div className={cn("flex items-center gap-2", collapsed ? "" : "pl-1")}>
          <Image src="/brand/spector-logo.png" alt="" width={24} height={24} priority className="size-6 shrink-0" />
          <span className={cn("text-[15px] font-semibold tracking-headline", collapsed && "sr-only")}>Spector</span>
        </div>
        {action}
      </div>

      {collapsed ? (
        <div className="flex flex-col items-center gap-3 px-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="New check" onClick={onNewCheck}>
                <SquarePen aria-hidden />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">New check</TooltipContent>
          </Tooltip>
        </div>
      ) : (
        <>
          <div className="px-3">
            <Button variant="outline" className="w-full justify-start" onClick={onNewCheck}>
              <SquarePen aria-hidden />
              New check
            </Button>
          </div>
          <h2 id={recentId} className="mt-3 px-4 text-xs font-medium text-muted-foreground">
            Recent
          </h2>
          {recent.length === 0 ? (
            <p className="px-4 text-sm leading-6 text-muted-foreground">Checks you run appear here</p>
          ) : (
            <ScrollArea className="min-h-0 flex-1">
              <ul aria-labelledby={recentId} className="flex flex-col gap-0.5 px-2 pb-3">
                {recent.map((check) => {
                  const current = check.id === activeId;
                  return (
                    <li key={check.id}>
                      <button
                        type="button"
                        onClick={() => onOpenRecent(check.id)}
                        aria-current={current ? "true" : undefined}
                        className={cn(
                          "flex min-h-11 w-full cursor-pointer flex-col items-start gap-0.5 rounded-control px-2.5 py-2 text-left hover:bg-accent",
                          current && "bg-accent",
                          FOCUS_RING,
                          "focus-visible:outline-offset-[-2px]",
                        )}
                      >
                        <span className="w-full truncate text-sm font-medium">{check.name}</span>
                        <span className="w-full truncate text-xs text-muted-foreground">
                          {[MODE_LABELS[check.mode], startedTime(check.startedAt)].filter(Boolean).join(" · ")}
                        </span>
                        {check.summary ? (
                          <span className="line-clamp-2 w-full text-xs leading-5 text-muted-foreground">{check.summary}</span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </ScrollArea>
          )}
        </>
      )}
    </nav>
  );
}

/** The rail's collapse toggle. */
export function CollapseButton({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed}
      onClick={onToggle}
      className="text-muted-foreground"
    >
      {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
    </Button>
  );
}
