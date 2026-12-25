"use client";

import { arrangeSidebar, isDirect, isUnread, waitingIn, type SidebarPart } from "@spector/core/messages";
import { Bookmark, ListChecks, MessageSquareText, Plus, Search, Send, Sparkles, SquarePen } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import { HOME_PATH } from "@/lib/site-routing";
import type { Person } from "@/server/messages/panels";
import type { MessagePrefs } from "@/server/messages/prefs";
import type { Sidebar as SidebarData, SidebarRow } from "@/server/messages/sidebar";
import { saveSection } from "@/server/messages/sidebar-actions";
import { useArranged } from "./arranged";
import { useAsk } from "./ask";
import { ConfirmDialog } from "./confirm-dialog";
import { useGo } from "./connection";
import { CreateChannel } from "./create-channel";
import { DesktopCard } from "./desktop-card";
import { useLeaveChannel } from "./leave-channel";
import { useLive } from "./live";
import { NewMessage } from "./new-message";
import { useOfferPlaces } from "./find-places";
import { waitingNow } from "./notices";
import { useOutbox } from "./outbox";
import { HOME } from "./places";
import { useReadAll } from "./read-all";
import { useSearch } from "./search-box";
import { FirmMenu, PointMenu, RowItems, SectionItems, type MenuOf } from "./sidebar-menus";
import { Place, Row, rowClass, Section } from "./sidebar-rows";
import { TextDialog } from "./text-dialog";
import { useDrag } from "./use-drag";

/** With ⌘ and ⇧, the views Slack has on the same keys. Chrome keeps ⌘⇧T, and ⌘N, unless Spector is installed as an app. */
const VIEW_KEYS: Record<string, string> = { a: "/messages/unreads", l: "/messages/channels", t: "/messages/threads", k: "/messages/dms", m: "/messages/activity" };

type Part = SidebarPart<SidebarRow>;

/** A section to name: a new one, for a conversation perhaps, or one there is. */
interface Naming {
  id: string | null;
  name: string;
  conversation?: string;
}

export interface MessagesSidebarProps {
  firmName: string;
  data: SidebarData;
  prefs: MessagePrefs;
  unreadThreads: number;
  /** Reminders that are due. */
  due: number;
  people: Person[];
  me: string;
}

/**
 * The sidebar: the firm's name with its menu, Search and New message, the views, then your own sections, Channels,
 * Direct messages and Spector. An unread conversation is bold, with a badge when it waits for you; the open one is
 * marked, and so is one with a message that wasn't sent. Each has a menu, and can be dragged to another section.
 * Alt+↑ and Alt+↓ move between conversations, Alt+Shift+↑ and Alt+Shift+↓ between unread ones. On a phone it's a page
 * of its own, Home, with Later among its rows.
 */
export function MessagesSidebar({ firmName, data, prefs, unreadThreads, due, people, me }: MessagesSidebarProps) {
  const params = useParams<{ channel?: string }>();
  const go = useGo();
  const pathname = usePathname();
  const { reload } = useLive();
  const { openShortcuts } = useShell();
  const { asked, ask, close, back } = useAsk();
  const { open: openSearch } = useSearch();
  const open = params.channel ?? null;
  const home = pathname === HOME;
  const Title = home ? "h1" : "h2";
  const { unsent } = useOutbox(me);
  const unsentIn = new Set(unsent.flatMap((u) => (u.error ? [u.row.channelId] : [])));
  const sidebar = useArranged(data, prefs);
  const { rows, sections, sort, unreadsOnly, shut } = sidebar;
  const parts = useMemo(() => arrangeSidebar(rows, { sections, sort, unreadsOnly, shut, open }), [rows, sections, sort, unreadsOnly, shut, open]);
  const frame = useRef<HTMLElement>(null);
  // The app's rail and the tab's title count the same.
  const waits = rows.reduce((n, r) => n + waitingIn(r), 0);
  useEffect(() => waitingNow(me, waits), [me, waits]);
  useOfferPlaces({ rows, people, me, open });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      const order = parts.flatMap((p) => p.shown);
      const list = e.shiftKey ? order.filter((r) => isUnread(r) || r.id === open) : order;
      if (!list.length) return;
      e.preventDefault();
      const at = list.findIndex((r) => r.id === open);
      const step = e.key === "ArrowDown" ? 1 : -1;
      const next = list[(at + step + list.length) % list.length];
      if (next && next.id !== open) go(`/messages/${next.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [parts, open, go]);

  const readAll = useReadAll();
  // Before the shell's own keys, which have ⌘⇧K too.
  const onShortcut = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape" && e.shiftKey && data.ready) {
      e.preventDefault();
      return void readAll(data.asOf);
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    // Where ? would be typed, in the composer.
    if (e.key === "/") {
      e.preventDefault();
      return openShortcuts();
    }
    const key = e.key.toLowerCase();
    const view = e.shiftKey ? VIEW_KEYS[key] : undefined;
    if (!view && (e.shiftKey || key !== "n")) return;
    e.preventDefault();
    e.stopPropagation();
    if (!view) return ask({ what: "message" });
    close();
    // Nothing keeps the keyboard, so the view takes it: Tab and the arrow keys go on from there, not from a link here.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    go(view);
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onShortcut(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // The menu of a conversation or a section. It keeps what it was for while it closes.
  const [menu, setMenu] = useState<{ of: MenuOf; open: boolean } | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [deleting, setDeleting] = useState<Part | null>(null);
  const showMenu = (of: MenuOf) => setMenu({ of, open: true });
  const menuFor = menu?.open && "row" in menu.of ? menu.of.row.id : null;
  /** What the menu was opened for, wherever it is by now. */
  const its = (): HTMLElement | null => {
    const of = menu?.of;
    const within = (selector: string) => frame.current?.querySelector<HTMLElement>(selector) ?? null;
    return of ? within("row" in of ? `[data-conversation="${of.row.id}"]` : `[data-section="${of.part.key}"] h3 button`) : null;
  };
  const backToIt = (e?: Event) => {
    const el = its();
    if (!el) return;
    e?.preventDefault();
    el.focus({ preventScroll: true });
  };
  const { leave, dialog: leaving } = useLeaveChannel(backToIt);

  const drag = useDrag(sidebar);
  const newSection = (conversation?: string) => setNaming({ id: null, name: "", conversation });
  const menuItems = (of: MenuOf) => {
    if ("part" in of) {
      const { part } = of;
      return (
        <SectionItems
          part={part}
          sidebar={sidebar}
          from={its}
          onNewSection={() => newSection()}
          onRename={() => setNaming({ id: part.key, name: part.name })}
          onDelete={() => (part.rows.length ? setDeleting(part) : sidebar.drop(part.key))}
        />
      );
    }
    // As it is now: something may have come in it since the menu opened.
    const row = rows.find((r) => r.id === of.row.id) ?? of.row;
    const details = () => {
      if (row.id !== open) go(`/messages/${row.id}`);
      ask({ what: "details", id: row.id }, its());
    };
    return <RowItems row={row} sidebar={sidebar} usual={prefs.notify} onDetails={details} onLeave={() => void leave({ id: row.id, kind: row.kind, title: `#${row.label}`, alone: row.alone })} onNewSection={() => newSection(row.id)} />;
  };

  return (
    <aside ref={frame} tabIndex={-1} aria-label="Conversations" className={cn("flex w-64 outline-none shrink-0 flex-col border-r border-line bg-paper", home ? "max-md:w-full max-md:border-r-0" : "max-md:hidden")}>
      <div className="flex h-[53px] shrink-0 items-center gap-0.5 border-b border-line pr-2 pl-4 max-md:gap-1 max-md:pl-5">
        <Title className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink max-md:text-[17px]">{data.ready ? <FirmMenu firmName={firmName} sidebar={sidebar} onNewSection={() => newSection()} /> : firmName}</Title>
        <IconButton label="Search messages" shortcut="⌘G" onClick={() => openSearch()}>
          <Search />
        </IconButton>
        <IconButton label="New message" shortcut="⌘N" onClick={() => ask({ what: "message" })}>
          <SquarePen />
        </IconButton>
      </div>
      {unreadsOnly ? (
        <p className="flex shrink-0 items-center justify-between gap-2 border-b border-line py-1 pr-2 pl-4 text-xs text-muted max-md:pl-5">
          Unread conversations only
          <Button variant="link" size="sm" onClick={() => sidebar.onlyUnreads(false)}>
            Show all
          </Button>
        </p>
      ) : null}
      <div className="flex-1 overflow-y-auto px-2 py-3 max-md:px-3">
        <ul className="mb-3">
          {data.ready ? (
            <Place href="/messages/unreads" at={pathname} Icon={ListChecks} news={rows.some(isUnread)}>
              Unreads
            </Place>
          ) : null}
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
        {parts.map((p) => (
          <Section
            key={p.key}
            id={p.key}
            title={p.name}
            shut={p.shut}
            onToggle={() => sidebar.toggle(p.key)}
            onMenu={data.ready ? (at) => showMenu({ ...at, part: p }) : undefined}
            heading={data.ready && p.own ? drag.heading(p) : undefined}
            over={drag.over === p.key}
            {...drag.target(p)}
          >
            {p.shown.map((r) => (
              <Row key={r.id} row={r} current={r.id === open} unsent={unsentIn.has(r.id)} lit={r.id === menuFor} onMenu={data.ready ? (at) => showMenu({ ...at, row: r }) : undefined} {...(data.ready && drag.row(r))} />
            ))}
            {p.rows.length || p.shut ? null : <li className="px-2 py-1 text-sm text-muted">{p.own ? "Drag a conversation here, or choose Move to in its menu" : p.key === "direct" ? "No direct messages yet" : "No channels yet"}</li>}
            {p.key === "channels" && data.ready && !p.shut && !unreadsOnly ? <AddChannels /> : null}
          </Section>
        ))}
        {unreadsOnly && parts.length === 0 ? <p className="px-2 pb-3 text-sm text-muted">You’re up to date.</p> : null}
        <Section id="spector" title="Spector" shut={shut.includes("spector")} onToggle={() => sidebar.toggle("spector")}>
          {/* Until Slice 6 the Spector conversation is the main chat. */}
          {shut.includes("spector") ? null : (
            <li>
              <Link href={HOME_PATH} className={rowClass(false)}>
                <Sparkles aria-hidden className="size-4 shrink-0 text-muted" />
                <span className="truncate">Spector</span>
              </Link>
            </li>
          )}
        </Section>
      </div>
      {data.ready ? <DesktopCard onDone={() => frame.current?.focus({ preventScroll: true })} /> : null}
      <PointMenu of={menu?.of ?? null} open={menu?.open ?? false} label={menu ? ("row" in menu.of ? menu.of.row.label : menu.of.part.name) : ""} onClose={() => setMenu((m) => m && { ...m, open: false })} back={backToIt}>
        {menu ? menuItems(menu.of) : null}
      </PointMenu>
      {naming ? (
        <TextDialog
          title={naming.id ? "Rename the section" : "New section"}
          description={naming.id ? undefined : "A section is yours alone. Put the conversations in it that belong together."}
          label="Name"
          value={naming.name}
          max={40}
          required
          action={naming.id ? "Save" : "Create section"}
          save={(name) => saveSection(naming.id, name)}
          onSaved={(id) => (naming.conversation ? sidebar.place(naming.conversation, id) : reload())}
          onClose={() => setNaming(null)}
          onCloseAutoFocus={backToIt}
        />
      ) : null}
      {deleting ? (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          description={`${deleting.rows.length === 1 ? "The conversation in it goes" : `The ${deleting.rows.length} conversations in it go`} back to ${[...new Set(deleting.rows.map((r) => (isDirect(r.kind) ? "Direct messages" : "Channels")))].sort().join(" and ")}.`}
          action="Delete section"
          danger
          run={async () => {
            sidebar.drop(deleting.key);
            return { ok: true, data: null };
          }}
          onClose={() => setDeleting(null)}
          onCloseAutoFocus={backToIt}
        />
      ) : null}
      {leaving}
      {asked?.what === "message" ? <NewMessage people={people} me={me} onClose={close} onCloseAutoFocus={back} /> : null}
      {asked?.what === "channel" ? <CreateChannel people={people} me={me} name={asked.name} onClose={close} onCloseAutoFocus={back} /> : null}
    </aside>
  );
}

/** Makes a channel, or finds one. */
function AddChannels() {
  const { ask } = useAsk();
  const go = useGo();
  const button = useRef<HTMLButtonElement>(null);
  const [making, setMaking] = useState(false);
  return (
    <li>
      <Menu onOpenChange={(open) => open && setMaking(false)}>
        <MenuTrigger asChild>
          <button ref={button} type="button" className={cn(rowClass(false), "w-full text-muted")}>
            <Plus aria-hidden className="size-4 shrink-0" />
            Add channels
          </button>
        </MenuTrigger>
        <MenuContent onCloseAutoFocus={(e) => making && e.preventDefault()}>
          <MenuItem
            onSelect={() => {
              setMaking(true);
              ask({ what: "channel" }, button.current);
            }}
          >
            Create a channel
          </MenuItem>
          <MenuItem onSelect={() => go("/messages/channels")}>Browse channels</MenuItem>
        </MenuContent>
      </Menu>
    </li>
  );
}
