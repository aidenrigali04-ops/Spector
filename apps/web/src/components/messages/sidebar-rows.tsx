"use client";

import { isDirect, isUnread, waitingIn } from "@spector/core/messages";
import { BellOff, ChevronDown, CircleAlert, Hash, Lock, MessageCircle, Moon, MoreHorizontal, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRef, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import type { SidebarRow } from "@/server/messages/sidebar";
import { useHeld } from "./message-actions";
import { PresenceDot, usePersonState } from "./presence";

/* What the sidebar is made of: its places, its sections, and their conversations. */

export const rowClass = (current: boolean) =>
  cn(
    "flex h-7 items-center gap-2 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:gap-3 max-md:text-[16px]",
    current ? "bg-cta-soft text-cta-ink" : "text-ink-2 hover:bg-nav-hover",
  );

/** A number on a row, with what it counts for screen readers. */
const Count = ({ n, className, children }: { n: number; className?: string; children: React.ReactNode }) => (
  <span className={cn("min-w-5 rounded-full bg-cta px-1.5 text-center text-xs font-semibold text-cta-fg", className)}>
    {n}
    <span className="sr-only">{children}</span>
  </span>
);

const NotSent = () => (
  <span title="A message wasn’t sent">
    <CircleAlert aria-hidden className="size-4 text-danger" />
    <span className="sr-only">, a message wasn’t sent</span>
  </span>
);

interface PlaceProps {
  href: string;
  at: string;
  Icon: LucideIcon;
  unread?: number;
  /** Something in it is new, however much. */
  news?: boolean;
  unsent?: boolean;
  className?: string;
  children: React.ReactNode;
}

/** A view that isn't a conversation, with how much in it is unread. */
export function Place({ href, at, Icon, unread = 0, news = false, unsent = false, className, children }: PlaceProps) {
  const current = at === href;
  const bold = unread > 0 || news;
  return (
    <li className={className}>
      <Link href={href} aria-current={current ? "page" : undefined} data-unread={bold || undefined} className={cn(rowClass(current), bold && !current && "font-semibold text-ink")}>
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">
          {children}
          {unread ? <span className="sr-only">, </span> : news ? <span className="sr-only">, something new</span> : null}
        </span>
        {unread ? <Count n={unread}> unread</Count> : null}
        {unsent ? <NotSent /> : null}
      </Link>
    </li>
  );
}

/** Opens a menu at a point of the window, or under what it's for. */
export type OpenMenu = (at: { x: number; y: number }) => void;

const under = (el: Element) => {
  const { left, bottom } = el.getBoundingClientRect();
  return { x: left + 24, y: bottom };
};

/** The menu's own button, for a mouse: it stands over the end of a row that's pointed at. */
export const More = ({ name, className, onOpen }: { name: string; className?: string; onOpen: OpenMenu }) => (
  <button
    type="button"
    tabIndex={-1}
    aria-label={`More for ${name}`}
    onClick={(e) => onOpen(under(e.currentTarget.parentElement!))}
    className={cn("absolute top-1/2 right-1 hidden size-5 -translate-y-1/2 items-center justify-center rounded text-icon outline-none group-hover:inline-flex hover:bg-surface-strong hover:text-ink max-md:hidden pointer-coarse:hidden", className)}
  >
    <MoreHorizontal aria-hidden className="size-4" />
  </button>
);

/** A menu that's opened every way there is. What it gives back goes on what the menu is for. */
export function useMenuOn<E extends HTMLElement>(open: OpenMenu | undefined) {
  const on = useRef<E>(null);
  // With a finger, by holding it.
  const held = useHeld(open ? () => open(under(on.current!)) : null);
  return {
    ref: on,
    ...held,
    onContextMenu: (e: React.MouseEvent) => {
      held.onContextMenu(e);
      if (!open || e.defaultPrevented) return;
      e.preventDefault();
      open({ x: e.clientX, y: e.clientY });
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (!open || !((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu")) return;
      e.preventDefault();
      open(under(e.currentTarget));
    },
  };
}

interface RowProps extends Pick<ComponentProps<"li">, "draggable" | "onDragStart" | "onDragEnd"> {
  row: SidebarRow;
  current: boolean;
  unsent: boolean;
  onMenu?: OpenMenu;
  /** Its menu is open. */
  lit: boolean;
}

/** A conversation. */
export function Row({ row, current, unsent, onMenu, lit, draggable, ...drag }: RowProps) {
  const { state, emoji, text, pausedUntil } = usePersonState(row.peerId);
  const menu = useMenuOn<HTMLLIElement>(onMenu);
  const unread = isUnread(row);
  const waiting = waitingIn(row);
  const Icon = row.kind === "dm" ? MessageCircle : row.kind === "group_dm" ? Users : row.isPrivate ? Lock : Hash;
  const record = row.kind === "client" || row.kind === "matter";
  // The link's name is its text ("bellhaven channel, unread", "Priya Natarajan, away, In court, 1 unread"): the
  // visible name and badge, with the rest for screen readers only, so the name always contains what's on screen.
  const said = [row.peerId && state, text, pausedUntil && "notifications paused", row.muted && "muted", !waiting && unread && "unread"].filter(Boolean);
  return (
    <li {...menu} {...drag} draggable={draggable} className="group relative">
      <Link
        href={`/messages/${row.id}`}
        // The row is what's dragged, and not its address.
        draggable={draggable === undefined ? undefined : false}
        aria-current={current ? "page" : undefined}
        data-unread={unread || undefined}
        data-conversation={row.id}
        className={cn(rowClass(current), "[-webkit-touch-callout:none]", !current && (unread ? "font-semibold text-ink" : row.muted && "text-muted"), !current && lit && "bg-nav-hover")}
      >
        {row.peerId ? (
          <span className="flex size-4 shrink-0 items-center justify-center">
            <PresenceDot state={state} />
          </span>
        ) : (
          <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        )}
        <span className="min-w-0 truncate">
          {row.label}
          <span className="sr-only">
            {isDirect(row.kind) ? "" : " channel"}
            {said.map((s) => `, ${s}`)}
            {waiting ? ", " : ""}
          </span>
        </span>
        {emoji ? (
          <span aria-hidden title={text ?? undefined} className="shrink-0">
            {emoji}
          </span>
        ) : null}
        {pausedUntil ? <Moon aria-hidden className="size-3 shrink-0 text-muted" /> : null}
        {/* The menu's button takes this place under the pointer. Unseen, it's still part of the link's name. */}
        <span className={cn("ml-auto flex shrink-0 items-center gap-1.5", onMenu && "md:group-hover:opacity-0")}>
          {row.muted ? <BellOff aria-hidden className="size-3 text-muted" /> : null}
          {record ? <span aria-hidden title={row.kind === "client" ? "Client channel" : "Matter channel"} className="size-1.5 rounded-full bg-line-strong" /> : null}
          {waiting ? <Count n={waiting}>{isDirect(row.kind) ? " unread" : waiting === 1 ? " mention" : " mentions"}</Count> : null}
          {unsent ? <NotSent /> : null}
        </span>
      </Link>
      {onMenu ? <More name={row.label} onOpen={onMenu} /> : null}
    </li>
  );
}

interface SectionProps extends Pick<ComponentProps<"section">, "onDragOver" | "onDragLeave" | "onDrop"> {
  id: string;
  title: string;
  shut: boolean;
  onToggle: () => void;
  onMenu?: OpenMenu;
  /** For moving it among the others by its heading. */
  heading?: Pick<ComponentProps<"h3">, "draggable" | "onDragStart" | "onDragEnd">;
  /** What's dragged would land here. */
  over?: boolean;
  children: React.ReactNode;
}

/** A section of conversations. Closed, it still has those that are unread. */
export function Section({ id, title, shut, onToggle, onMenu, heading, over = false, children, ...drop }: SectionProps) {
  const menu = useMenuOn<HTMLHeadingElement>(onMenu);
  return (
    <section {...drop} data-section={id} className={cn("mb-3 rounded-md", over && "bg-cta-soft ring-1 ring-cta-line")}>
      <h3 {...menu} {...heading} className="group relative">
        <button
          type="button"
          aria-expanded={!shut}
          onClick={onToggle}
          className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted outline-none hover:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:text-[15px]"
        >
          <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", shut && "-rotate-90")} />
          <span className="truncate">{title}</span>
        </button>
        {onMenu ? <More name={title} onOpen={onMenu} /> : null}
      </h3>
      <ul className="mt-0.5 flex flex-col empty:hidden">{children}</ul>
    </section>
  );
}
