"use client";

import { Button } from "@/components/ui/button";
import { FOCUS_RING } from "@/components/ui/scope";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import type { CheckRecord } from "@/lib/check-record";
import { usePersistentState } from "@/lib/use-persistent-state";
import { CHECK_STATE_WORDS, MODE_LABELS } from "@spector/core";
import { ChevronDown, MessageSquare, PanelLeftClose, PanelLeftOpen, SquarePen } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, type ReactNode } from "react";
import { MemberBlock, SignedOutFoot, useMember } from "./member-block";
import { isCurrent, NAV_GROUP_LABELS, type NavItem } from "./nav";
import { LOAD_FAILED_COPY } from "@/lib/use-recent-checks";

export interface SidebarProps {
  /** The page links (`navItems`), in order. */
  items?: NavItem[];
  /** The latest checks from the store, newest first (`useRecentChecks`). Left out: no Recent section. */
  recent?: CheckRecord[];
  /** Runs as the New check link is followed (it goes to `/`). */
  onNewCheck?: () => void;
  /** False until the list has loaded: the list area stays blank instead of flashing its empty state. Default true. */
  ready?: boolean;
  /** The list couldn't be loaded: a quiet note instead of the empty state. */
  recentFailed?: boolean;
  /** The member's latest chats (C4), listed in Recent beside the checks, newest first. */
  recentChats?: RecentChat[];
  /** Accounts exist here (the local firm database is on): signed out, the foot offers Sign in and Create account. */
  accounts?: boolean;
}

/** A chat in Recent. */
export interface RecentChat {
  id: string;
  title: string | null;
  updatedAt: string;
}

/** Recent's rows: checks and chats together, newest first, at most `limit`. */
export function recentRows(checks: readonly CheckRecord[], chats: readonly RecentChat[], limit = 8) {
  const rows = [
    ...checks.map((check) => ({ kind: "check" as const, at: check.startedAt, check })),
    ...chats.map((chat) => ({ kind: "chat" as const, at: chat.updatedAt, chat })),
  ];
  if (chats.length === 0) return rows;
  return rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}

/** A chat's name in Recent: its title (the first question), or "New chat" before it has one. */
export const chatName = (chat: RecentChat) => chat.title ?? "New chat";

/** "2:14 PM" today; "Dec 5, 2:14 PM" on another day. */
function startedTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** A row: 44px for touch, 36px under a mouse. */
const ROW = "min-h-11 pointer-fine:min-h-9";

/**
 * One page link. The current page is shown by a tint, a 2px bar and medium weight, never colour alone.
 * A placement looks like any other link.
 */
function NavLink({
  item,
  current,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  current: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={current ? "page" : undefined}
      aria-label={collapsed ? item.label : undefined}
      className={cn(
        "relative flex items-center gap-3 rounded-control text-small transition-colors hover:bg-accent",
        ROW,
        collapsed ? "w-11 justify-center pointer-fine:w-9" : "w-full px-3",
        current && "bg-accent font-medium",
        // The bar: inside the row's left edge, so it shows in the rail and the drawer alike.
        current &&
          "before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-foreground",
        FOCUS_RING,
        "focus-visible:outline-offset-[-2px]",
      )}
    >
      <Icon
        aria-hidden
        className={cn("size-4 shrink-0", current ? "text-foreground" : "text-muted-foreground")}
      />
      {collapsed ? null : <span className="min-w-0 truncate">{item.label}</span>}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">{item.label}</TooltipContent>
    </Tooltip>
  );
}

function NavList({
  items,
  pathname,
  collapsed,
  onNavigate,
  labelledBy,
  className,
}: {
  items: NavItem[];
  pathname: string | null;
  collapsed: boolean;
  onNavigate?: () => void;
  labelledBy?: string;
  className?: string;
}) {
  if (items.length === 0) return null;
  return (
    <ul
      aria-labelledby={labelledBy}
      className={cn("flex flex-col gap-0.5", collapsed ? "items-center px-3" : "px-3", className)}
    >
      {items.map((item) => (
        <li key={item.href}>
          <NavLink
            item={item}
            current={isCurrent(item.href, pathname)}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        </li>
      ))}
    </ul>
  );
}

/** The groups under a caption. "work" has none: its links sit in the top list, right under History. */
const GROUPS = ["tools", "firm"] as const;

/**
 * localStorage: the folded sections, comma-separated ("firm,recent"); "none" when every one is open.
 * Unset: Firm starts folded (none of its screens works yet), the rest open.
 */
export const FOLDED_KEY = "spector:nav-folded";
const FOLDED_DEFAULT = "firm";

/**
 * A section's caption as a button that folds it: the label, then a small chevron (down when open).
 * 16px above; a 32px row under a mouse, 44px for touch.
 */
function SectionToggle({
  id,
  listId,
  open,
  onToggle,
  children,
}: {
  id: string;
  listId: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <h2 id={id} className="px-3 pt-4">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        className={cn(
          "flex min-h-11 items-center gap-1 rounded-control px-1 text-caption font-medium text-muted-foreground transition-colors hover:text-foreground pointer-fine:min-h-8",
          FOCUS_RING,
        )}
      >
        {children}
        <ChevronDown
          aria-hidden
          className={cn("size-3 shrink-0 transition-[rotate]", !open && "-rotate-90")}
        />
      </button>
    </h2>
  );
}

/**
 * The sidebar: the mark and name, "New check" (its one prominent element), one flat list (History, then
 * Work's links), Tools, Firm and Recent under quiet captions that fold (remembered; Firm starts folded), then the account row (its menu holds the
 * foot links and Sign out) or, signed out, the foot links.
 * The middle scrolls when the window is short. `collapsed` shows icons only, each with a tooltip. `action`
 * is the button at the top right: the collapse toggle in the rail, the close button in the drawer.
 * `onNavigate` runs when any link is followed (the drawer closes).
 */
export function Sidebar({
  items = [],
  recent,
  onNewCheck,
  ready = true,
  recentFailed = false,
  recentChats = [],
  accounts = false,
  collapsed = false,
  action,
  onNavigate,
  className,
}: SidebarProps & {
  collapsed?: boolean;
  action?: ReactNode;
  onNavigate?: () => void;
  className?: string;
}) {
  const baseId = useId();
  const recentId = `${baseId}-recent`;
  const pathname = usePathname();
  const member = useMember();
  const [foldedValue, setFoldedValue] = usePersistentState(FOLDED_KEY, FOLDED_DEFAULT);
  const folded = new Set(foldedValue.split(",").filter((name) => name && name !== "none"));
  const toggleSection = (section: string) => {
    const next = new Set(folded);
    if (!next.delete(section)) next.add(section);
    setFoldedValue(next.size === 0 ? "none" : [...next].join(","));
  };
  // The top list: the main links, then Work's, with no caption between them.
  const main = items.filter((i) => i.group === "main" || i.group === "work");
  const foot = items.filter((i) => i.group === "foot");

  const newCheck = () => {
    onNewCheck?.();
    onNavigate?.();
  };

  return (
    <nav aria-label="Spector" className={cn("flex h-full min-h-0 flex-col bg-card", className)}>
      <div
        className={cn(
          "flex shrink-0 items-center gap-2 px-3",
          collapsed ? "flex-col gap-2 pt-2" : "h-12 justify-between pl-4",
        )}
      >
        <div className="flex items-center gap-2">
          <Image
            src="/brand/spector-logo.png"
            alt=""
            width={24}
            height={24}
            priority
            className="size-6 shrink-0"
          />
          <span
            className={cn("text-small font-medium text-muted-foreground", collapsed && "sr-only")}
          >
            Spector
          </span>
        </div>
        {action}
      </div>

      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center px-3 pt-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button asChild variant="ghost" size="icon">
                <Link href="/" aria-label="New check" onClick={newCheck}>
                  <SquarePen aria-hidden />
                </Link>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">New check</TooltipContent>
          </Tooltip>
        </div>
      ) : (
        <div className="shrink-0 px-3 pt-2">
          <Button
            asChild
            variant="outline"
            size="lg"
            className="w-full justify-start px-3 text-small font-semibold"
          >
            <Link href="/" onClick={newCheck}>
              <SquarePen aria-hidden />
              New check
            </Link>
          </Button>
        </div>
      )}

      {/* A plain scroller: Radix ScrollArea's table-display wrapper stops `truncate` from working. */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <NavList
          items={main}
          pathname={pathname}
          collapsed={collapsed}
          onNavigate={onNavigate}
          className="pt-2"
        />
        {GROUPS.map((group) => {
          const groupItems = items.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          const id = `${baseId}-${group}`;
          const listId = `${id}-list`;
          // The rail always shows every icon. A folded group still shows the page on screen.
          const open = collapsed || !folded.has(group);
          const shown = open ? groupItems : groupItems.filter((i) => isCurrent(i.href, pathname));
          return (
            <div key={group}>
              {collapsed ? (
                <div role="presentation" className="mx-auto my-3 h-px w-6 bg-border" />
              ) : (
                <SectionToggle
                  id={id}
                  listId={listId}
                  open={open}
                  onToggle={() => toggleSection(group)}
                >
                  {NAV_GROUP_LABELS[group]}
                </SectionToggle>
              )}
              <div id={listId}>
                <NavList
                  items={shown}
                  pathname={pathname}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                  labelledBy={collapsed ? undefined : id}
                />
              </div>
            </div>
          );
        })}

        {collapsed || recent === undefined ? null : (
          <>
            <SectionToggle
              id={recentId}
              listId={`${recentId}-list`}
              open={!folded.has("recent")}
              onToggle={() => toggleSection("recent")}
            >
              Recent
            </SectionToggle>
            <div id={`${recentId}-list`}>
              {folded.has("recent") || !ready ? null : recentFailed && recent.length === 0 ? (
                <p className="px-4 text-small text-muted-foreground">{LOAD_FAILED_COPY}</p>
              ) : recent.length === 0 && recentChats.length === 0 ? (
                <p className="px-4 text-small text-muted-foreground">Checks you run appear here</p>
              ) : (
                <ul aria-labelledby={recentId} className="flex flex-col gap-1 px-3">
                  {recentRows(recent, recentChats).map((row) => {
                    if (row.kind === "chat") {
                      const chatHref = `/chats/${encodeURIComponent(row.chat.id)}`;
                      const chatCurrent = isCurrent(chatHref, pathname);
                      return (
                        <li key={`chat-${row.chat.id}`}>
                          <Link
                            href={chatHref}
                            onClick={onNavigate}
                            aria-current={chatCurrent ? "page" : undefined}
                            title={`Chat · ${startedTime(row.chat.updatedAt)}`}
                            className={cn(
                              "relative flex min-h-11 w-full flex-col items-start rounded-control px-3 py-2 text-left transition-colors hover:bg-accent",
                              chatCurrent && "bg-accent",
                              chatCurrent &&
                                "before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-foreground",
                              FOCUS_RING,
                              "focus-visible:outline-offset-[-2px]",
                            )}
                          >
                            <span className="flex w-full items-center gap-2 text-small font-medium">
                              <MessageSquare aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate">{chatName(row.chat)}</span>
                            </span>
                            <span className="w-full truncate text-caption text-muted-foreground">{`Chat · ${startedTime(row.chat.updatedAt)}`}</span>
                          </Link>
                        </li>
                      );
                    }
                    const check = row.check;
                    const href = `/checks/${encodeURIComponent(check.id)}`;
                    const current = isCurrent(href, pathname);
                    const detail = [
                      MODE_LABELS[check.mode],
                      CHECK_STATE_WORDS[check.state],
                      startedTime(check.startedAt),
                    ]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <li key={check.id}>
                        <Link
                          href={href}
                          onClick={onNavigate}
                          aria-current={current ? "page" : undefined}
                          title={check.summary ? `${detail} · ${check.summary}` : detail}
                          className={cn(
                            "relative flex min-h-11 w-full flex-col items-start rounded-control px-3 py-2 text-left transition-colors hover:bg-accent",
                            current && "bg-accent",
                            current &&
                              "before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-foreground",
                            FOCUS_RING,
                            "focus-visible:outline-offset-[-2px]",
                          )}
                        >
                          <span className="w-full truncate text-small font-medium">
                            {check.documentName}
                          </span>
                          <span className="w-full truncate text-caption text-muted-foreground">
                            {detail}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      {/* The foot: signed in, one account row whose menu holds the foot links and Sign out; signed out, the foot links as rows, then (with accounts) Sign in and Create account. */}
      {member ? (
        <MemberBlock collapsed={collapsed} items={foot} onNavigate={onNavigate} />
      ) : (
        <>
          <NavList
            items={foot}
            pathname={pathname}
            collapsed={collapsed}
            onNavigate={onNavigate}
            className="shrink-0 border-t border-border py-2"
          />
          {accounts ? <SignedOutFoot collapsed={collapsed} onNavigate={onNavigate} /> : null}
        </>
      )}
    </nav>
  );
}

/** The rail's collapse toggle. */
export function CollapseButton({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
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
