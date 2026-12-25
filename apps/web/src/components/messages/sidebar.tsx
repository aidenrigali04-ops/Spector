"use client";

import { Bookmark, ChevronDown, CircleAlert, Hash, Lock, MessageCircle, MessageSquareText, Search, Send, Sparkles, SquarePen, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { IconButton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { HOME_PATH } from "@/lib/site-routing";
import type { Person } from "@/server/messages/panels";
import type { Sidebar as SidebarData, SidebarRow } from "@/server/messages/sidebar";
import { useGo } from "./connection";
import { NewMessage } from "./new-message";
import { useOutbox } from "./outbox";
import { HOME } from "./places";
import { PresenceDot, usePersonState } from "./presence";
import { useSearch } from "./search-box";

/** With ⌘ and ⇧, the views Slack has on the same keys. Chrome keeps ⌘⇧T, and ⌘N, unless Spector is installed as an app. */
const VIEW_KEYS: Record<string, string> = { t: "/messages/threads", k: "/messages/dms", m: "/messages/activity" };

/**
 * The sidebar: the firm's name, Search and New message, Threads, Drafts & sent, then Channels (A to Z), Direct messages (latest
 * first) and Spector, each collapsible. An unread channel is bold, with a badge when it mentions you; the open one is
 * marked, and so is one with a message that wasn't sent. Alt+↑ and Alt+↓ move between conversations, Alt+Shift+↑ and Alt+Shift+↓ between unread ones.
 * On a phone it's a page of its own, Home, with Later among its rows.
 */
export function MessagesSidebar({ firmName, data, unreadThreads, due, people, me }: { firmName: string; data: SidebarData; unreadThreads: number; due: number; people: Person[]; me: string }) {
  const params = useParams<{ channel?: string }>();
  const go = useGo();
  const pathname = usePathname();
  const open = params.channel ?? null;
  const home = pathname === HOME;
  const Title = home ? "h1" : "h2";
  const { unsent } = useOutbox(me);
  const unsentIn = new Set(unsent.flatMap((u) => (u.error ? [u.row.channelId] : [])));
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const [writing, setWriting] = useState(false);
  const { open: openSearch } = useSearch();
  const order = useMemo(() => [...data.channels, ...data.direct], [data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const list = e.shiftKey ? order.filter((r) => r.unread > 0 || r.id === open) : order;
      if (!list.length) return;
      e.preventDefault();
      const at = list.findIndex((r) => r.id === open);
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = list[(at + step + list.length) % list.length];
      if (next && next.id !== open) go(`/messages/${next.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, open, go]);

  // Before the shell's own keys, which have ⌘⇧K too.
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    const view = e.shiftKey ? VIEW_KEYS[key] : undefined;
    if (!view && (e.shiftKey || key !== "n")) return;
    e.preventDefault();
    e.stopPropagation();
    setWriting(!view);
    if (!view) return;
    // Nothing keeps the keyboard, so the view takes it: Tab and the arrow keys go on from there, not from a link here.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    go(view);
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <aside aria-label="Conversations" className={cn("flex w-64 shrink-0 flex-col border-r border-line bg-paper", home ? "max-md:w-full max-md:border-r-0" : "max-md:hidden")}>
      <div className="flex h-[53px] shrink-0 items-center gap-0.5 border-b border-line pr-2 pl-4 max-md:gap-1 max-md:pl-5">
        <Title className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink max-md:text-[17px]">{firmName}</Title>
        <IconButton label="Search messages" shortcut="⌘G" onClick={() => openSearch()}>
          <Search />
        </IconButton>
        <IconButton label="New message" shortcut="⌘N" onClick={() => setWriting(true)}>
          <SquarePen />
        </IconButton>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3 max-md:px-3">
        <ul className="mb-3">
          <Place href="/messages/threads" at={pathname} Icon={MessageSquareText} unread={unreadThreads}>
            Threads
          </Place>
          <Place href="/messages/later" at={pathname} Icon={Bookmark} unread={due} className="md:hidden">
            Later
          </Place>
          {/* It lists them all, those for a conversation that's closed to you since too. */}
          <Place href="/messages/drafts" at={pathname} Icon={Send} unsent={unsentIn.size > 0}>
            Drafts & sent
          </Place>
        </ul>
        <Section title="Channels" shut={shut.channels} onToggle={() => setShut((s) => ({ ...s, channels: !s.channels }))}>
          {data.channels.map((r) => (
            <Row key={r.id} row={r} current={r.id === open} unsent={unsentIn.has(r.id)} />
          ))}
        </Section>
        <Section title="Direct messages" shut={shut.direct} onToggle={() => setShut((s) => ({ ...s, direct: !s.direct }))}>
          {data.direct.map((r) => (
            <Row key={r.id} row={r} current={r.id === open} unsent={unsentIn.has(r.id)} />
          ))}
          {data.direct.length === 0 ? <li className="px-2 py-1 text-sm text-muted">No direct messages yet</li> : null}
        </Section>
        <Section title="Spector" shut={shut.spector} onToggle={() => setShut((s) => ({ ...s, spector: !s.spector }))}>
          {/* Until Slice 6 the Spector conversation is the main chat. */}
          <li>
            <Link href={HOME_PATH} className={rowClass(false)}>
              <Sparkles aria-hidden className="size-4 shrink-0 text-muted" />
              <span className="truncate">Spector</span>
            </Link>
          </li>
        </Section>
      </div>
      <NewMessage people={people} me={me} open={writing} onOpenChange={setWriting} />
    </aside>
  );
}

/** A view that isn't a conversation, with how much in it is unread. */
function Place({ href, at, Icon, unread = 0, unsent = false, className, children }: { href: string; at: string; Icon: LucideIcon; unread?: number; unsent?: boolean; className?: string; children: React.ReactNode }) {
  const current = at === href;
  return (
    <li className={className}>
      <Link href={href} aria-current={current ? "page" : undefined} data-unread={unread > 0 || undefined} className={cn(rowClass(current), unread > 0 && !current && "font-semibold text-ink")}>
        <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 truncate">
          {children}
          {unread ? <span className="sr-only">, </span> : null}
        </span>
        {unread ? <Count n={unread}> unread</Count> : null}
        {unsent ? <NotSent /> : null}
      </Link>
    </li>
  );
}

/** A number on a row, with what it counts for screen readers. */
const Count = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <span className="min-w-5 rounded-full bg-cta px-1.5 text-center text-xs font-semibold text-cta-fg">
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

function Section({ title, shut, onToggle, children }: { title: string; shut?: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <section className="mb-3">
      <h3>
        <button
          type="button"
          aria-expanded={!shut}
          onClick={onToggle}
          className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted outline-none hover:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11 max-md:text-[15px]"
        >
          <ChevronDown aria-hidden className={cn("size-3.5 transition-transform motion-reduce:transition-none", shut && "-rotate-90")} />
          {title}
        </button>
      </h3>
      {shut ? null : <ul className="mt-0.5 flex flex-col">{children}</ul>}
    </section>
  );
}

const rowClass = (current: boolean) =>
  cn(
    "flex h-7 items-center gap-2 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-11 max-md:gap-3 max-md:text-[16px]",
    current ? "bg-cta-soft text-cta-ink" : "text-ink-2 hover:bg-nav-hover",
  );

function Row({ row, current, unsent }: { row: SidebarRow; current: boolean; unsent: boolean }) {
  const { state, emoji, text } = usePersonState(row.peerId);
  const unread = row.unread > 0;
  const Icon = row.kind === "dm" ? MessageCircle : row.kind === "group_dm" ? Users : row.isPrivate ? Lock : Hash;
  // The link's name is its text ("bellhaven channel, unread", "Priya Natarajan, away, In court, 1 mention"): the
  // visible name and badge, with the rest for screen readers only, so the name always contains what's on screen.
  const isDm = row.kind === "dm" || row.kind === "group_dm";
  const status = emoji || text;
  const hidden = `${isDm ? "" : " channel"}${row.peerId ? `, ${state}` : ""}${text ? `, ${text}` : ""}${row.mentions ? ", " : unread ? ", unread" : ""}`;
  return (
    <li>
      <Link
        href={`/messages/${row.id}`}
        aria-current={current ? "page" : undefined}
        data-unread={unread || undefined}
        className={cn(rowClass(current), unread && !current && "font-semibold text-ink")}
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
          <span className="sr-only">{hidden}</span>
        </span>
        {status ? (
          <span aria-hidden title={text ?? undefined} className="shrink-0">
            {emoji}
          </span>
        ) : null}
        {(row.kind === "client" || row.kind === "matter") && (
          <span aria-hidden title={row.kind === "client" ? "Client channel" : "Matter channel"} className="ml-auto size-1.5 shrink-0 rounded-full bg-line-strong" />
        )}
        {row.mentions > 0 || unsent ? (
          <span className={cn("flex items-center gap-1", !(row.kind === "client" || row.kind === "matter") && "ml-auto")}>
            {row.mentions > 0 ? <Count n={row.mentions}>{row.mentions === 1 ? " mention" : " mentions"}</Count> : null}
            {unsent ? <NotSent /> : null}
          </span>
        ) : null}
      </Link>
    </li>
  );
}
