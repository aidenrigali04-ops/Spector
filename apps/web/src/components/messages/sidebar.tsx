"use client";

import { ChevronDown, Hash, Lock, MessageCircle, Send, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { Sidebar as SidebarData, SidebarRow } from "@/server/messages/sidebar";
import { useLive } from "./live";

/**
 * The sidebar: the firm's name, Channels (A to Z), Direct messages (latest first) and Spector, each collapsible.
 * An unread channel is bold, with a badge when it mentions you; the open one is marked. Alt+↑ and Alt+↓ move between
 * conversations, Alt+Shift+↑ and Alt+Shift+↓ between unread ones.
 */
export function MessagesSidebar({ firmName, data }: { firmName: string; data: SidebarData }) {
  const params = useParams<{ channel?: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const open = params.channel ?? null;
  const [shut, setShut] = useState<Record<string, boolean>>({});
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
      if (next && next.id !== open) router.push(`/messages/${next.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order, open, router]);

  return (
    <aside aria-label="Conversations" className="flex w-64 shrink-0 flex-col border-r border-line bg-paper max-md:hidden">
      <div className="flex h-[53px] shrink-0 items-center border-b border-line px-4">
        <h2 className="truncate text-[15px] font-semibold text-ink">{firmName}</h2>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        <Link href="/messages/drafts" aria-current={pathname === "/messages/drafts" ? "page" : undefined} className={cn(rowClass(pathname === "/messages/drafts"), "mb-3")}>
          <Send aria-hidden className="size-4 shrink-0 text-muted" />
          Drafts & sent
        </Link>
        <Section title="Channels" shut={shut.channels} onToggle={() => setShut((s) => ({ ...s, channels: !s.channels }))}>
          {data.channels.map((r) => (
            <Row key={r.id} row={r} current={r.id === open} />
          ))}
        </Section>
        <Section title="Direct messages" shut={shut.direct} onToggle={() => setShut((s) => ({ ...s, direct: !s.direct }))}>
          {data.direct.map((r) => (
            <Row key={r.id} row={r} current={r.id === open} />
          ))}
          {data.direct.length === 0 ? <li className="px-2 py-1 text-sm text-muted">No direct messages yet</li> : null}
        </Section>
        <Section title="Spector" shut={shut.spector} onToggle={() => setShut((s) => ({ ...s, spector: !s.spector }))}>
          {/* Until Slice 6 the Spector conversation is the main chat. */}
          <li>
            <Link href="/" className={rowClass(false)}>
              <Sparkles aria-hidden className="size-4 shrink-0 text-muted" />
              <span className="truncate">Spector</span>
            </Link>
          </li>
        </Section>
      </div>
    </aside>
  );
}

function Section({ title, shut, onToggle, children }: { title: string; shut?: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <section className="mb-3">
      <h3>
        <button
          type="button"
          aria-expanded={!shut}
          onClick={onToggle}
          className="flex w-full items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted outline-none hover:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring"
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
    "flex h-7 items-center gap-2 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
    current ? "bg-cta-soft text-cta-ink" : "text-ink-2 hover:bg-nav-hover",
  );

function Row({ row, current }: { row: SidebarRow; current: boolean }) {
  const { presence } = useLive();
  const unread = row.unread > 0;
  const state = row.peerId ? (presence[row.peerId] ?? "away") : null;
  const Icon = row.kind === "dm" ? MessageCircle : row.kind === "group_dm" ? Users : row.isPrivate ? Lock : Hash;
  // The link's name is its text ("bellhaven channel, unread", "Priya Natarajan, away, 1 mention"): the visible name
  // and badge, with the rest for screen readers only, so the name always contains what's on screen.
  const isDm = row.kind === "dm" || row.kind === "group_dm";
  const hidden = `${isDm ? "" : " channel"}${state ? `, ${state}` : ""}${row.mentions ? ", " : unread ? ", unread" : ""}`;
  return (
    <li>
      <Link
        href={`/messages/${row.id}`}
        aria-current={current ? "page" : undefined}
        data-unread={unread || undefined}
        className={cn(rowClass(current), unread && !current && "font-semibold text-ink")}
      >
        {state ? (
          <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
            <span className={cn("size-2 rounded-full border", state === "active" ? "border-ok bg-ok" : "border-muted bg-transparent")} />
          </span>
        ) : (
          <Icon aria-hidden className="size-4 shrink-0 text-muted" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {row.label}
          <span className="sr-only">{hidden}</span>
        </span>
        {(row.kind === "client" || row.kind === "matter") && (
          <span aria-hidden title={row.kind === "client" ? "Client channel" : "Matter channel"} className="size-1.5 shrink-0 rounded-full bg-line-strong" />
        )}
        {row.mentions > 0 ? (
          <span className="min-w-5 rounded-full bg-cta px-1.5 text-center text-xs font-semibold text-cta-fg">
            {row.mentions}
            <span className="sr-only">{row.mentions === 1 ? " mention" : " mentions"}</span>
          </span>
        ) : null}
      </Link>
    </li>
  );
}
