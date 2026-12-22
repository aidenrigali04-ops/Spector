"use client";

import { meetingsHref, type MeetingsFolder } from "@spector/core/meetings";
import { Folder, Home, Inbox, Lock, MessageSquare, Search, Users, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useShell } from "@/components/shell/shell-context";
import { cn } from "@/lib/cn";
import type { MatterFolder } from "@/server/meetings/home";

/*
 * The Meetings sidebar (redesign R1), Spector's take on Granola's: search, Home, Shared with me, Ask Spector, then
 * My notes and the matters as folders with their counts, and Not filed. Each folder is an address, so Back and a
 * shared link land on it. On a phone the same folders sit in a row above the list.
 */

const sameFolder = (a: MeetingsFolder, b: MeetingsFolder) => a.kind === b.kind && (a.kind !== "matter" || (b.kind === "matter" && a.matterId === b.matterId));

export function MeetingsSidebar({ folder, q, matters, unfiled }: { folder: MeetingsFolder; q: string; matters: MatterFolder[]; unfiled: number }) {
  const { startChat } = useShell();
  const on = (f: MeetingsFolder) => q === "" && sameFolder(folder, f);
  return (
    <aside aria-label="Meetings" className="scroll-quiet hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-line px-3 py-3.5 md:flex">
      <MeetingSearch q={q} />
      <nav aria-label="Meetings folders" className="mt-3 flex flex-col gap-0.5">
        <Item href="/meetings" icon={<Home aria-hidden />} on={on({ kind: "home" })}>
          Home
        </Item>
        <Item href={meetingsHref({ kind: "shared" })} icon={<Users aria-hidden />} on={on({ kind: "shared" })}>
          Shared with me
        </Item>
        <button type="button" onClick={() => startChat()} className={ROW}>
          <MessageSquare aria-hidden />
          Ask Spector
        </button>
        <p className="mx-2.5 mt-5 mb-1.5 text-xs font-medium text-muted">Spaces</p>
        <Item href={meetingsHref({ kind: "mine" })} icon={<Lock aria-hidden />} on={on({ kind: "mine" })}>
          My notes
        </Item>
        <p className="mx-2.5 mt-5 mb-1.5 text-xs font-medium text-muted" id="matter-folders">
          Matters
        </p>
        {matters.length === 0 ? <p className="mx-2.5 text-xs text-muted">Meetings filed to a matter gather here.</p> : null}
        <ul aria-labelledby="matter-folders" className="flex flex-col gap-0.5">
          {matters.map((m) => (
            <li key={m.id}>
              <Item href={meetingsHref({ kind: "matter", matterId: m.id })} icon={<Folder aria-hidden />} on={on({ kind: "matter", matterId: m.id })} count={m.count}>
                {m.name}
              </Item>
            </li>
          ))}
        </ul>
        <Item href={meetingsHref({ kind: "unfiled" })} icon={<Inbox aria-hidden />} on={on({ kind: "unfiled" })} count={unfiled} quiet>
          Not filed
        </Item>
      </nav>
    </aside>
  );
}

const ROW =
  "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-cta [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted";

function Item({ href, icon, on, count, quiet, children }: { href: string; icon: ReactNode; on: boolean; count?: number; quiet?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(ROW, on && "bg-cta-soft font-medium text-cta-ink [&_svg]:text-cta-ink", quiet && !on && "text-ink-2")}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined ? <span className="text-xs text-muted tabular-nums">{count}</span> : null}
    </Link>
  );
}

/** Searches meeting titles and the notes the person can read; the search is the address's `?q=`. */
export function MeetingSearch({ q, className }: { q: string; className?: string }) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const [seen, setSeen] = useState(q);
  if (q !== seen) {
    setSeen(q);
    setText(q);
  }
  return (
    <form
      role="search"
      className={cn("relative", className)}
      onSubmit={(e) => {
        e.preventDefault();
        const t = text.trim();
        router.push(t ? `/meetings?q=${encodeURIComponent(t)}` : "/meetings");
      }}
    >
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
      <input
        type="search"
        aria-label="Search meetings"
        placeholder="Search meetings"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={200}
        className="h-9 w-full rounded-md border border-line bg-paper pr-8 pl-8 text-sm text-ink outline-none placeholder:text-muted focus-visible:border-cta focus-visible:ring-2 focus-visible:ring-cta/30 [&::-webkit-search-cancel-button]:hidden"
      />
      {text ? (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            setText("");
            if (q) router.push("/meetings");
          }}
          className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded text-muted hover:text-ink"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      ) : null}
    </form>
  );
}

/** The folders on a phone: a row above the list, with the search. */
export function PhoneFolders({ folder, q, unfiled }: { folder: MeetingsFolder; q: string; unfiled: number }) {
  const on = (f: MeetingsFolder) => q === "" && sameFolder(folder, f);
  const chips: [MeetingsFolder, string][] = [
    [{ kind: "home" }, "Home"],
    [{ kind: "shared" }, "Shared with me"],
    [{ kind: "mine" }, "My notes"],
    [{ kind: "unfiled" }, unfiled ? `Not filed · ${unfiled}` : "Not filed"],
  ];
  return (
    <div className="mb-4 flex flex-col gap-3 md:hidden">
      <MeetingSearch q={q} />
      <nav aria-label="Meetings folders" className="scroll-quiet -mx-4 flex gap-1.5 overflow-x-auto px-4">
        {chips.map(([f, label]) => (
          <Link
            key={f.kind}
            href={meetingsHref(f)}
            aria-current={on(f) ? "page" : undefined}
            className={cn(
              "inline-flex h-9 shrink-0 items-center rounded-full border px-3 text-sm",
              on(f) ? "border-transparent bg-cta-soft font-medium text-cta-ink" : "border-line text-ink-2",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
