"use client";

import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/scope";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import type { RecentCheck } from "@/lib/check-session";
import { MODE_LABELS } from "@spector/core";
import { PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import Image from "next/image";
import { useId, type ReactNode } from "react";
import { MemberBlock } from "./member-block";

export interface SidebarProps {
  /** This session's checks, newest first (`useCheckSession().recent`). */
  recent: RecentCheck[];
  /** The run on screen, marked as current in the list. */
  activeId: string | null;
  /** Back to an empty chat. */
  onNewCheck: () => void;
  /** Show one of the recent checks. */
  onOpenRecent: (id: string) => void;
  /** False until the stored session has been read: the list area stays blank instead of flashing its empty state. Default true. */
  ready?: boolean;
}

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
  ready = true,
  collapsed = false,
  action,
  className,
}: SidebarProps & { collapsed?: boolean; action?: ReactNode; className?: string }) {
  const recentId = useId();
  return (
    <nav aria-label="Spector" className={cn("flex h-full min-h-0 flex-col bg-card", className)}>
      <div className={cn("flex shrink-0 items-center gap-2 px-3", collapsed ? "flex-col gap-2 pt-2" : "h-12 justify-between pl-4")}>
        <div className="flex items-center gap-2">
          <Image src="/brand/spector-logo.png" alt="" width={24} height={24} priority className="size-6 shrink-0" />
          <span className={cn("text-small font-medium text-muted-foreground", collapsed && "sr-only")}>Spector</span>
        </div>
        {action}
      </div>

      {collapsed ? (
        <div className="flex flex-col items-center px-3 pt-2">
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
          <div className="px-3 pt-2">
            <Button variant="outline" size="lg" className="w-full justify-start px-3 text-small font-semibold" onClick={onNewCheck}>
              <SquarePen aria-hidden />
              New check
            </Button>
          </div>
          <h2 id={recentId} className="px-4 pt-6 pb-2 text-caption font-medium text-muted-foreground">
            Recent
          </h2>
          {!ready ? null : recent.length === 0 ? (
            <p className="px-4 text-small text-muted-foreground">Checks you run appear here</p>
          ) : (
            // A plain scroller: Radix ScrollArea's table-display wrapper stops `truncate` from working.
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ul aria-labelledby={recentId} className="flex flex-col gap-1 px-3 pb-4">
                {recent.map((check) => {
                  const current = check.id === activeId;
                  const detail = [MODE_LABELS[check.mode], startedTime(check.startedAt), check.summary].filter(Boolean).join(" · ");
                  return (
                    <li key={check.id}>
                      <button
                        type="button"
                        onClick={() => onOpenRecent(check.id)}
                        aria-current={current ? "true" : undefined}
                        title={detail}
                        className={cn(
                          "flex min-h-11 w-full cursor-pointer flex-col items-start rounded-control px-3 py-2 text-left transition-colors hover:bg-accent",
                          current && "bg-accent",
                          FOCUS_RING,
                          "focus-visible:outline-offset-[-2px]",
                        )}
                      >
                        <span className="w-full truncate text-small font-medium">{check.name}</span>
                        <span className="w-full truncate text-caption text-muted-foreground">{detail}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
      <MemberBlock collapsed={collapsed} />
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
