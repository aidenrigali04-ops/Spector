"use client";

import { listTime } from "@spector/core/messages";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { ChatThread } from "@/components/chat/chat-thread";
import type { NavFeatures } from "@/components/shell/nav";
import { Button } from "@/components/ui";
import { UNFILED } from "@/lib/chat-scope";
import { Back } from "./phone";
import { SPECTOR, spectorChat } from "./places";

/*
 * Spector inside Messages (Slice 6): the main chat, with Messages around it. The chats are the same ones, so each is in
 * the app's own list too, and opens there or here.
 */

/** What's over a chat here, as a conversation has its header. */
export function SpectorBar({ children, onNew = null }: { children: React.ReactNode; onNew?: "link" | null }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-[53px] shrink-0 items-center gap-2.5 border-b border-line px-5 max-md:gap-2">
        <Back />
        <SpectorMark size={18} />
        <p className="flex-1 text-[17px] font-semibold text-ink">Spector</p>
        {onNew ? (
          <Button asChild size="sm">
            <Link href={SPECTOR}>New chat</Link>
          </Button>
        ) : null}
      </div>
      {children}
    </div>
  );
}

/** A chat someone may come back to. */
export interface PastChat {
  id: string;
  title: string | null;
  /** The client or matter it's about. */
  about: string | null;
  at: string;
}

/**
 * A new chat. It's made when its first question is sent, and the address moves to it with nothing drawn again, as on
 * Home. Leaving that address, for another chat or a new one, starts this page over.
 */
export function NewSpectorChat({ nav, past, timeZone, now }: { nav: NavFeatures; past: PastChat[]; timeZone: string; now: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [held, setHeld] = useState<{ key: number; path: string | null }>({ key: 0, path: null });
  const [seen, setSeen] = useState(pathname);
  if (seen !== pathname) {
    setSeen(pathname);
    if (held.path && pathname !== held.path) setHeld({ key: held.key + 1, path: null });
  }
  // Back or Forward to a chat this page made and no longer holds: the browser kept this page for its address, so the
  // chat's own is fetched.
  const elsewhere = pathname.startsWith(`${SPECTOR}/`) && pathname !== held.path;
  useEffect(() => {
    if (elsewhere) router.refresh();
  }, [elsewhere, router]);
  const start = {
    scope: UNFILED,
    onCreated: (id: string) => {
      const path = spectorChat(id);
      setHeld((h) => ({ ...h, path }));
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
    },
  };
  return (
    <SpectorBar onNew={held.path ? "link" : null}>
      <ChatThread
        key={held.key}
        chatId={null}
        start={start}
        title={null}
        messages={NONE}
        matter={null}
        filedChecks={0}
        nav={nav}
        home={SPECTOR}
        below={past.length ? <Past chats={past} timeZone={timeZone} now={new Date(now)} /> : null}
      />
    </SpectorBar>
  );
}

/** The same array every time: the thread reads its messages again when they change. */
const NONE: never[] = [];

function Past({ chats, timeZone, now }: { chats: PastChat[]; timeZone: string; now: Date }) {
  return (
    <section aria-labelledby="past-chats" className="mt-2">
      <h2 id="past-chats" className="px-3 text-xs font-medium text-muted">
        Recent chats
      </h2>
      <ul className="mt-1 flex flex-col">
        {chats.map((c) => (
          <li key={c.id}>
            <Link href={spectorChat(c.id)} className="flex items-baseline gap-3 rounded-md px-3 py-2 text-sm outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
              <span className="min-w-0 flex-1 truncate text-ink">{c.title ?? "New chat"}</span>
              {c.about ? <span className="max-w-[40%] shrink-0 truncate text-xs text-muted">{c.about}</span> : null}
              <span className="shrink-0 text-xs text-muted">{listTime(c.at, now, timeZone)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
