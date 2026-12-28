"use client";

import { pauseChoices, untilText, whenDue } from "@spector/core/messages";
import { Bell, Bookmark, CircleOff, Files, Hash, Home, MessageCircle, Moon, MoreHorizontal, Plus, Settings2, SmilePlus, SquarePen, Sun, Users, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Avatar, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Badges } from "@/server/messages/activity";
import { setAway, setStatus } from "@/server/messages/people-actions";
import { pauseNotifications } from "@/server/messages/sidebar-actions";
import type { Result } from "@/server/messages/write";
import { useAsk, type Asked } from "./ask";
import { useNarrow } from "./phone";
import { HOME, isView } from "./places";
import { Preferences } from "./preferences";
import { PresenceDot, useMyState } from "./presence";
import { StatusDialog } from "./status-dialog";
import { useClock } from "./use-clock";
import { offline } from "./use-messages";
import { WhenDialog } from "./when-dialog";

export interface RailCounts extends Badges {
  /** Unread messages in direct messages. */
  dms: number;
}

const NOTHING: RailCounts = { threads: 0, activity: 0, more: false, due: 0, dms: 0 };

interface RailProps {
  me: { id: string; name: string };
  counts: RailCounts;
  /** Channels, preferences and pausing are in the database (channelsReady). */
  ready: boolean;
  timeZone: string;
  now: string;
}

/** Messages' own narrow rail, Slack's in Spector's colors: Home, DMs, Activity, Later and More, what you can make, and you. On a phone it's the tabs under a list. */
export function MessagesRail({ counts, ...you }: RailProps) {
  const at = usePathname();
  return (
    <Rail at={at} counts={counts}>
      {you.ready ? (
        <>
          <More at={at} />
          <Make />
        </>
      ) : null}
      <You {...you} />
    </Rail>
  );
}

/** What More leads to. On a phone they're in Home's menu. */
const MORE = [
  { href: "/messages/files", label: "Files", Icon: Files },
  { href: "/messages/channels", label: "Channels", Icon: Hash },
  { href: "/messages/people", label: "People", Icon: Users },
];

/** The rail before anyone's counts are here: its links, in place. */
export function Rail({ at = null, counts = NOTHING, children }: { at?: string | null; counts?: RailCounts; children?: React.ReactNode }) {
  const views = [
    { href: "/messages/dms", label: "DMs", Icon: MessageCircle, count: counts.dms },
    { href: "/messages/activity", label: "Activity", Icon: Bell, count: counts.activity, dot: counts.more },
    // On a phone it's a row in Home.
    { href: "/messages/later", label: "Later", Icon: Bookmark, count: counts.due, offPhone: true },
  ];
  const view = views.find((v) => at?.startsWith(v.href));
  const more = MORE.some((v) => v.href === at);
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
      <RailLink href="/messages" label="Home" Icon={Home} current={at !== null && !view && !more} className="max-md:hidden" />
      <RailLink href={HOME} label="Home" Icon={Home} current={at !== null && (!view || view.offPhone === true)} className="md:hidden" />
      {views.map(({ offPhone, ...v }) => (
        <RailLink key={v.href} {...v} current={v.href === view?.href} className={offPhone && "max-md:hidden"} />
      ))}
      {children}
    </nav>
  );
}

const ICON = "relative flex size-8 items-center justify-center rounded-md";
const TAB = "group flex w-12 flex-col items-center gap-0.5 rounded-md py-1 text-[11px] font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:flex-1";

/** A view, with how much in it is waiting for you, or a dot when it can wait. */
function RailLink({ href, label, Icon, current, count = 0, dot = false, className }: { href: string; label: string; Icon: LucideIcon; current: boolean; count?: number; dot?: boolean; className?: string | false }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={cn(TAB, className)}
    >
      <span className={cn(ICON, current ? "bg-cta-soft text-cta-ink" : "text-icon group-hover:bg-nav-hover")}>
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

/** Messages' other lists. */
function More({ at }: { at: string }) {
  const current = MORE.find((v) => v.href === at);
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" className={cn(TAB, "max-md:hidden")}>
          <span className={cn(ICON, current ? "bg-cta-soft text-cta-ink" : "text-icon group-hover:bg-nav-hover")}>
            <MoreHorizontal aria-hidden className="size-4" />
          </span>
          More
        </button>
      </MenuTrigger>
      <MenuContent side="right">
        {MORE.map(({ href, label, Icon }) => (
          <MenuItem key={href} asChild>
            <Link href={href} aria-current={current?.href === href ? "page" : undefined}>
              <Icon aria-hidden />
              {label}
            </Link>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

/** A message, or a channel to write them in. */
function Make() {
  const { ask } = useAsk();
  const button = useRef<HTMLButtonElement>(null);
  const [taken, setTaken] = useState(false);
  const asking = (what: Asked) => {
    setTaken(true);
    ask(what, button.current);
  };
  return (
    <Menu onOpenChange={(open) => open && setTaken(false)}>
      <MenuTrigger asChild>
        <button
          ref={button}
          type="button"
          aria-label="Create"
          className="mb-1 inline-flex size-8 items-center justify-center rounded-full border border-line bg-paper text-icon outline-none hover:bg-nav-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-ring max-md:hidden md:mt-auto"
        >
          <Plus aria-hidden className="size-4" />
        </button>
      </MenuTrigger>
      <MenuContent side="right" align="end" onCloseAutoFocus={(e) => taken && e.preventDefault()}>
        <MenuItem onSelect={() => asking({ what: "message" })}>
          <SquarePen aria-hidden />
          New message
        </MenuItem>
        <MenuItem onSelect={() => asking({ what: "channel" })}>
          <Hash aria-hidden />
          Create a channel
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

/** You as your colleagues see you, and the menu to change it. */
function You({ me, ready, timeZone, now }: Omit<RailProps, "counts">) {
  const { notify } = useShell();
  const { asked, ask, close, back } = useAsk();
  const status = useMyState(me.id);
  const clock = useClock(now);
  const [taken, setTaken] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const narrow = useNarrow();
  const has = Boolean(status.emoji || status.text);
  const state = status.state === "active" ? "Active" : "Away";
  const run = async (write: () => Promise<Result<unknown>>) => {
    const r = await write().catch(offline("Nothing changed."));
    if (!r.ok) notify(r.error, { tone: "danger" });
  };
  const asking = (what: Asked) => {
    setTaken(true);
    ask(what, button.current);
  };
  const props = { timeZone, onClose: close, onCloseAutoFocus: back };
  return (
    <>
      <Menu onOpenChange={(open) => open && setTaken(false)}>
        <MenuTrigger asChild>
          <button
            ref={button}
            type="button"
            aria-label={`You: ${state.toLowerCase()}${has ? `, ${[status.emoji, status.text].filter(Boolean).join(" ")}` : ""}${status.pausedUntil ? ", notifications paused" : ""}`}
            className={cn(TAB, "md:w-auto md:rounded-full md:p-0", !ready && "md:mt-auto")}
          >
            <span className="relative flex items-center justify-center max-md:size-8">
              <Avatar name={me.name} size="md" />
              {status.pausedUntil ? (
                <span aria-hidden className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-paper text-icon ring-1 ring-line">
                  <Moon className="size-2.5" />
                </span>
              ) : (
                <PresenceDot state={status.state} className="absolute -right-0.5 -bottom-0.5 size-2.5 ring-2 ring-desk max-md:right-0 max-md:bottom-0" />
              )}
            </span>
            <span className="md:hidden">You</span>
          </button>
        </MenuTrigger>
        <MenuContent side={narrow ? "top" : "right"} align="end" className="w-64" onCloseAutoFocus={(e) => taken && e.preventDefault()}>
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
            {status.pausedUntil ? <span className="mt-1 block">Notifications paused {untilText(status.pausedUntil, clock, timeZone)}</span> : null}
          </MenuLabel>
          <MenuSeparator />
          <MenuItem onSelect={() => asking({ what: "status" })}>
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
          {ready ? (
            <>
              <MenuSeparator />
              {status.pausedUntil ? (
                <MenuItem onSelect={() => void run(() => pauseNotifications(null))}>
                  <Bell aria-hidden />
                  Resume notifications
                </MenuItem>
              ) : (
                <MenuItem onSelect={() => asking({ what: "pause" })}>
                  <Moon aria-hidden />
                  Pause notifications
                </MenuItem>
              )}
              <MenuItem onSelect={() => asking({ what: "preferences" })}>
                <Settings2 aria-hidden />
                Preferences
              </MenuItem>
            </>
          ) : null}
        </MenuContent>
      </Menu>
      {asked?.what === "status" ? <StatusDialog {...props} current={status} /> : null}
      {asked?.what === "preferences" ? <Preferences {...props} /> : null}
      {asked?.what === "pause" ? (
        <WhenDialog
          {...props}
          title="Pause notifications"
          description="Colleagues see that they’re paused, and until when. What comes meanwhile waits for you in Messages."
          choices={(from) => pauseChoices(from, timeZone)}
          action="Pause until then"
          clear={status.pausedUntil ? "Resume notifications" : undefined}
          onSet={(at) => void run(() => pauseNotifications(at))}
        />
      ) : null}
    </>
  );
}
