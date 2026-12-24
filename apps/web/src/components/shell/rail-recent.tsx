"use client";

import { clsx } from "clsx";
import { ChevronRight, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CHECK_STATE_WORDS, MODE_LABELS } from "@spector/core";
import type { CheckRecord } from "@/lib/check-record";
import { useRecentChats } from "@/lib/use-recent-chats";
import { LOAD_FAILED_COPY, RECENT_LIMIT, useRecentChecks } from "@/lib/use-recent-checks";
import { useViewerOrNull } from "../viewer";
import { ChatMenu, RenameField, renameChat } from "./chat-menu";
import { historyOn } from "./nav";
import { useShell } from "./shell-context";

/** A chat in Recent. */
export interface RecentChat {
  id: string;
  title: string | null;
  updatedAt: string;
  /** Pinned by this member: listed first, under Pinned. */
  pinned?: boolean;
  /** False for a chat shared with this member (under Shared with me). Missing reads as their own. */
  owned?: boolean;
  sharedBy?: string | null;
  archived?: boolean;
  /** The chat's matter, for its menu (a filed chat can't be added to another). */
  matter?: { id: string; name: string } | null;
  /** A client chat's client, for its menu (not filed or shared yet, D1). */
  client?: { id: string; name: string } | null;
}

type RecentRow = ReturnType<typeof recentRows>[number];

/** Recent's groups, in order: Pinned, Shared with me, then Today, Previous 7 days and Older. Empty groups are left out. */
export function groupRecent(rows: readonly RecentRow[], now: Date = new Date()): { label: string; rows: RecentRow[] }[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
  const groups: Record<string, RecentRow[]> = {
    Pinned: [],
    "Shared with me": [],
    Today: [],
    "Previous 7 days": [],
    Older: [],
  };
  for (const row of rows) {
    const at = Date.parse(row.at);
    if (row.kind === "chat" && row.chat.pinned) groups.Pinned!.push(row);
    else if (row.kind === "chat" && row.chat.owned === false) groups["Shared with me"]!.push(row);
    else if (at >= startOfToday) groups.Today!.push(row);
    else if (at >= weekAgo) groups["Previous 7 days"]!.push(row);
    else groups.Older!.push(row);
  }
  return Object.entries(groups)
    .filter(([, list]) => list.length > 0)
    .map(([label, list]) => ({ label, rows: list }));
}

/** A long title fades out at the right edge instead of an ellipsis. */
const FADE = "min-w-0 flex-1 overflow-hidden whitespace-nowrap [mask-image:linear-gradient(to_right,black_80%,transparent)]";

/** Recent's rows: checks and chats together, newest first, at most `limit`. */
export function recentRows(
  checks: readonly CheckRecord[],
  chats: readonly RecentChat[],
  limit = RECENT_LIMIT,
) {
  const rows = [
    ...checks.map((check) => ({ kind: "check" as const, at: check.startedAt, check })),
    ...chats.map((chat) => ({ kind: "chat" as const, at: chat.updatedAt, chat })),
  ];
  if (chats.length === 0) return rows;
  // Pinned chats are kept whatever their age (the list asked for them first).
  const sorted = rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const pinned = sorted.filter((r) => r.kind === "chat" && r.chat.pinned);
  return [...pinned, ...sorted.filter((r) => !(r.kind === "chat" && r.chat.pinned))].slice(0, Math.max(limit, pinned.length));
}

/** A chat's name in Recent: its title (the first question), or "New chat" before it has one. */
export const chatName = (chat: RecentChat) => chat.title ?? "New chat";

/** "2:14 PM" today; "Dec 5, 2:14 PM" on another day. */
export function startedTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === now.toDateString()) return time;
  return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

const rowClass = (current: boolean) =>
  clsx(
    // Above the rail's sliding key (rail.tsx), which marks the current row: under it, the row's text was hidden.
    "relative z-[1] flex h-8 w-full items-center gap-2 rounded-[8px] px-2 text-left text-sm text-ink-2 transition-colors duration-[120ms] ease-out hover:bg-nav-hover hover:text-ink motion-reduce:transition-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta",
    current && "font-medium text-ink hover:bg-transparent",
  );

/**
 * The rail's Recent: the latest checks and chats, newest first. Chats are a member's; checks are kept for a
 * member (the hosted database) or, on this computer, for anyone. Fetched again on each page change and when
 * a run starts or settles (`refreshRecent`).
 */
export function RailRecent({ pathname }: { pathname: string | null }) {
  const { nav, recentKey } = useShell();
  const viewer = useViewerOrNull();
  const chatsOn = nav.chatOn === true && viewer !== null;
  // Where checks are off there's nothing to load, so nothing to say couldn't be loaded.
  const checksOn = historyOn(nav) && (viewer !== null || nav.visitorHistory === true);
  const fetched = useRecentChecks(RECENT_LIMIT, { enabled: checksOn, refresh: recentKey });
  const chats = useRecentChats(RECENT_LIMIT, { enabled: chatsOn, refresh: recentKey });
  if (!checksOn && !chatsOn) return null;
  if (checksOn && !fetched.ready) return null;
  const rows = recentRows(checksOn ? fetched.checks : [], chats);
  if (rows.length === 0) {
    return (
      <p className="px-2 py-1 text-xs text-muted">
        {checksOn && fetched.failed ? LOAD_FAILED_COPY : "Checks and chats you start appear here"}
      </p>
    );
  }
  return (
    <div aria-label="Recent" role="group" className="flex flex-col">
      {groupRecent(rows).map((group) => (
        <section key={group.label} aria-label={group.label} className="flex flex-col">
          <h3 className="px-2 pt-3 pb-1 text-[11px] font-medium text-muted">{group.label}</h3>
          <ul className="flex flex-col gap-px">
      {group.rows.map((row) => {
        if (row.kind === "chat") {
          const href = `/chats/${encodeURIComponent(row.chat.id)}`;
          return <ChatRow key={`chat-${row.chat.id}`} chat={row.chat} current={pathname === href} />;
        }
        const check = row.check;
        const href = `/checks/${encodeURIComponent(check.id)}`;
        const current = pathname === href;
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
              aria-current={current ? "page" : undefined}
              title={check.summary ? `${detail} · ${check.summary}` : detail}
              className={rowClass(current)}
            >
              <span className={FADE}>{check.documentName}</span>
              <span data-testid="recent-state" className="shrink-0 text-xs text-muted">
                {CHECK_STATE_WORDS[check.state]}
              </span>
            </Link>
          </li>
        );
      })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * A chat's row: its link, and a ⋯ that appears on hover or focus and opens the chat's menu (ChatMenu, the same as
 * the header's). Rename edits the row in place. In the Archived list (`archivedList`) the menu is Unarchive and Delete.
 */
export function ChatRow({ chat, current, archivedList = false }: { chat: RecentChat; current: boolean; archivedList?: boolean }) {
  const shell = useShell();
  const [renaming, setRenaming] = useState(false);
  const [renamed, setRenamed] = useState<string | null>(null);
  const name = renamed ?? chatName(chat);
  const href = `/chats/${encodeURIComponent(chat.id)}`;
  if (renaming) {
    return (
      <li className="px-0.5 py-0.5">
        <RenameField
          className="w-full"
          initial={name}
          onCancel={() => setRenaming(false)}
          onDone={async (value) => {
            setRenaming(false);
            const saved = await renameChat(chat.id, value, name, shell.notify);
            if (saved !== null) {
              setRenamed(saved);
              shell.refreshRecent(`rename:${Date.now()}`);
            }
          }}
        />
      </li>
    );
  }
  return (
    <li className="group/chat relative">
      <Link
        href={href}
        aria-current={current ? "page" : undefined}
        title={`${name} · ${chat.owned === false && chat.sharedBy ? `Shared by ${chat.sharedBy}` : "Chat"} · ${startedTime(chat.updatedAt)}`}
        className={clsx(rowClass(current), "pr-8")}
      >
        <span className={FADE}>{name}</span>
        <span data-testid="recent-state" className="sr-only">
          Chat
        </span>
      </Link>
      <ChatMenu
        chat={{
          id: chat.id,
          title: name,
          owned: chat.owned !== false,
          sharedBy: chat.sharedBy ?? null,
          pinned: chat.pinned === true,
          archived: archivedList || chat.archived === true,
          matter: chat.matter ?? null,
          client: chat.client ?? null,
        }}
        archivedList={archivedList}
        onRename={() => setRenaming(true)}
        onChange={(change) => {
          // The chat on screen is gone: start a new one.
          if (change.kind === "deleted" && current) shell.startChat();
        }}
        trigger={
          <button
            type="button"
            aria-label={`Options for ${name}`}
            className="absolute top-1 right-1 z-[2] inline-flex size-6 items-center justify-center rounded-[6px] text-icon opacity-0 transition-opacity duration-[120ms] ease-out group-hover/chat:opacity-100 group-focus-within/chat:opacity-100 hover:bg-surface-strong focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-cta data-[state=open]:opacity-100 motion-reduce:transition-none"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        }
      />
    </li>
  );
}

/**
 * Archived, at the bottom of the rail's chats: collapsed until opened, then the member's archived chats, each with
 * Unarchive and Delete in its ⋯. Fetched only while open, and again when a menu changes the list.
 */
export function ArchivedChats({ pathname }: { pathname: string | null }) {
  const { nav, recentKey } = useShell();
  const viewer = useViewerOrNull();
  const [open, setOpen] = useState(false);
  const on = nav.chatOn === true && viewer !== null;
  const chats = useRecentChats(50, { enabled: on && open, refresh: recentKey, archived: true });
  if (!on) return null;
  return (
    <section aria-label="Archived" className="flex flex-col pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-7 items-center gap-1 rounded-[8px] px-2 text-left text-[11px] font-medium text-muted transition-colors duration-[120ms] ease-out hover:bg-nav-hover hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta motion-reduce:transition-none"
      >
        <ChevronRight aria-hidden className={clsx("size-3 transition-transform duration-[150ms] motion-reduce:transition-none", open && "rotate-90")} />
        Archived
      </button>
      {open ? (
        chats.length === 0 ? (
          <p className="px-2 py-1 text-xs text-muted">No archived chats</p>
        ) : (
          <ul aria-label="Archived chats" className="flex flex-col gap-px">
            {chats.map((chat) => (
              <ChatRow key={chat.id} chat={chat} current={pathname === `/chats/${encodeURIComponent(chat.id)}`} archivedList />
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}
