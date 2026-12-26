"use client";

import { whenDue } from "@spector/core/messages";
import { Bell, Bookmark, CircleOff, Home, MessageCircle, SmilePlus, Sun, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Badges } from "@/server/messages/activity";
import { setAway, setStatus } from "@/server/messages/people-actions";
import { useNarrow } from "./phone";
import { HOME, isView } from "./places";
import { PresenceDot, useMyState } from "./presence";
import { StatusDialog } from "./status-dialog";
import { useClock } from "./use-clock";
import { offline } from "./use-messages";

export interface RailCounts extends Badges {
  /** Unread messages in direct messages. */
  dms: number;
}

const NOTHING: RailCounts = { threads: 0, activity: 0, more: false, due: 0, dms: 0 };

interface RailProps {
  me: { id: string; name: string };
  counts: RailCounts;
  timeZone: string;
  now: string;
}

/** Messages' own narrow rail, Slack's in Spector's colors: Home, DMs, Activity and Later, and you. On a phone it's the tabs under a list. */
export function MessagesRail({ me, counts, timeZone, now }: RailProps) {
  return (
    <Rail at={usePathname()} counts={counts}>
      <You me={me} timeZone={timeZone} now={now} />
    </Rail>
  );
}

/** The rail before anyone's counts are here: its links, in place. */
export function Rail({ at = null, counts = NOTHING, children }: { at?: string | null; counts?: RailCounts; children?: React.ReactNode }) {
  const views = [
    { href: "/messages/dms", label: "DMs", Icon: MessageCircle, count: counts.dms },
    { href: "/messages/activity", label: "Activity", Icon: Bell, count: counts.activity, dot: counts.more },
    // On a phone it's a row in Home.
    { href: "/messages/later", label: "Later", Icon: Bookmark, count: counts.due, offPhone: true },
  ];
  const view = views.find((v) => at?.startsWith(v.href));
  return (
    <nav
      aria-label="Messages"
      className={cn(
        "flex shrink-0 items-center border-line bg-desk max-md:order-last max-md:border-t max-md:px-2 max-md:pt-1 max-md:pb-[max(0.25rem,env(safe-area-inset-bottom))] md:w-14 md:flex-col md:gap-1 md:border-r md:py-3",
        // A conversation has the whole of a phone. Until the address is known, it may be one.
        !(at && isView(at)) && "max-md:hidden",
      )}
    >
      {/* Home is the list on a phone. In a wide window that's always there, and Home opens a conversation beside it. */}
      <RailLink href="/messages" label="Home" Icon={Home} current={at !== null && !view} className="max-md:hidden" />
      <RailLink href={HOME} label="Home" Icon={Home} current={at !== null && (!view || view.offPhone === true)} className="md:hidden" />
      {views.map(({ offPhone, ...v }) => (
        <RailLink key={v.href} {...v} current={v.href === view?.href} className={offPhone && "max-md:hidden"} />
      ))}
      {children}
    </nav>
  );
}

const TAB = "group flex w-12 flex-col items-center gap-0.5 rounded-md py-1 text-[11px] font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:flex-1";

/** A view, with how much in it is waiting for you, or a dot when it can wait. */
function RailLink({ href, label, Icon, current, count = 0, dot = false, className }: { href: string; label: string; Icon: LucideIcon; current: boolean; count?: number; dot?: boolean; className?: string | false }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(TAB, className)}
    >
      <span className={cn("relative flex size-8 items-center justify-center rounded-md", current ? "bg-cta-soft text-cta-ink" : "text-icon group-hover:bg-nav-hover")}>
        <Icon aria-hidden className="size-4" />
        {count ? (
          <span aria-hidden className="absolute -top-1 -right-1.5 min-w-4 rounded-full bg-cta px-1 text-center text-[10px] leading-4 font-semibold text-cta-fg ring-2 ring-desk">
            {count > 99 ? "99+" : count}
          </span>
        ) : dot ? (
          <span aria-hidden className="absolute top-0.5 right-0.5 size-2 rounded-full bg-cta ring-2 ring-desk" />
        ) : null}
      </span>
      {label}
      {count || dot ? <span className="sr-only">, {count ? `${count} new` : "something new"}</span> : null}
    </Link>
  );
}

/** You as your colleagues see you, and the menu to change it. */
function You({ me, timeZone, now }: Omit<RailProps, "counts">) {
  const { notify } = useShell();
  const status = useMyState(me.id);
  const clock = useClock(now);
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const narrow = useNarrow();
  const has = Boolean(status.emoji || status.text);
  const state = status.state === "active" ? "Active" : "Away";
  const run = async (write: () => ReturnType<typeof setAway>) => {
    const r = await write().catch(offline("Nothing changed."));
    if (!r.ok) notify(r.error, { tone: "danger" });
  };
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button ref={button} type="button" aria-label={`You: ${state.toLowerCase()}${has ? `, ${[status.emoji, status.text].filter(Boolean).join(" ")}` : ""}`} className={cn(TAB, "md:mt-auto md:w-auto md:rounded-full md:p-0")}>
            <span className="relative flex items-center justify-center max-md:size-8">
              <Avatar name={me.name} size="md" />
              <PresenceDot state={status.state} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-desk max-md:right-0 max-md:bottom-0" />
            </span>
            <span className="md:hidden">You</span>
          </button>
        </MenuTrigger>
        <MenuContent side={narrow ? "top" : "right"} align="end" className="w-64" onCloseAutoFocus={(e) => editing && e.preventDefault()}>
          <MenuLabel>
            <span className="block text-sm font-semibold text-ink">{me.name}</span>
            <span className="flex items-center gap-1.5">
              <PresenceDot state={status.state} />
              {state}
            </span>
            {has ? (
              <span className="mt-1 block text-ink-2">
                {status.emoji} {status.text}
                {status.clearsAt ? <span className="text-muted">, until {whenDue(status.clearsAt, clock, timeZone)}</span> : null}
              </span>
            ) : null}
          </MenuLabel>
          <MenuSeparator />
          <MenuItem onSelect={() => setEditing(true)}>
            <SmilePlus aria-hidden />
            {has ? "Change your status" : "Set a status"}
          </MenuItem>
          {has ? (
            <MenuItem onSelect={() => void run(() => setStatus({ emoji: "", text: "", clearsAt: null }))}>
              <X aria-hidden />
              Clear status
            </MenuItem>
          ) : null}
          <MenuItem onSelect={() => void run(() => setAway(!status.away))}>
            {status.away ? <Sun aria-hidden /> : <CircleOff aria-hidden />}
            {status.away ? "Set yourself as active" : "Set yourself as away"}
          </MenuItem>
        </MenuContent>
      </Menu>
      {editing ? (
        <StatusDialog
          current={status}
          timeZone={timeZone}
          onClose={() => setEditing(false)}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            button.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
