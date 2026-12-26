"use client";

import type { RecordSearch as FoundPages } from "@spector/db";
import { findHash } from "@/lib/find-words";
import { scrollWithin } from "@/lib/scroll-within";
import { clsx } from "clsx";
import { CircleQuestionMark, CornerDownLeft, FileSearch, FileText, Keyboard, MessageSquare, PenLine, Scale, Search, SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MODULES } from "@/lib/modules";
import { useRecentChats } from "@/lib/use-recent-chats";
import type { PaletteDoc } from "@/server/docs/record-queries";
import { ProductLogo } from "@/components/brand/logos";
import { useFoundMeetings } from "../meetings/finder";
import { useFoundInMessages } from "../messages/finder";
import { foundText, notCovered, NOT_ON_PAGE, recordHref } from "../records/record-results";
import { askRecords, NO_ANSWER, type NoAnswer } from "../records/search-api";
import { Kbd } from "../ui";
import { useViewerOrNull } from "../viewer";
import type { FoundMeeting } from "@/server/meetings/search";
import { helpHref } from "./help-link";
import type { RecentChat } from "./rail-recent";
import { useShell, type ShellNav } from "./shell-context";

interface Command {
  id: string;
  group: "Messages" | "Actions" | "Chats" | "Clients" | "Matters" | "Meetings" | "Meeting notes" | "Documents" | "Records" | "Go to";
  label: string;
  detail?: string;
  /** A product logo for places, an icon for everything else. */
  art: React.ReactNode;
  shortcut?: string;
  run: () => void;
}

/** ⌘K: one box to find a chat, a client, a matter or a page of its records, a meeting, start a task, or go anywhere. In Messages, a conversation or a colleague first. */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-palette)] bg-[rgb(14_20_34/0.2)] animate-fade" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[14vh] left-1/2 z-[var(--z-palette)] flex max-h-[min(520px,72vh)] w-[min(600px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-lg bg-card shadow-modal animate-rise outline-none"
        >
          <Dialog.Title className="sr-only">Search Spector</Dialog.Title>
          {/* Mounted only while open, so every visit starts with an empty box. */}
          {open ? (
            <Suspense fallback={null}>
              <PaletteBody close={() => onOpenChange(false)} />
            </Suspense>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The chats searched by title (the member's latest; the list route reads at most 50). */
const CHAT_LIMIT = 50;
/** How long typing pauses before clients and matters are asked for. */
const SEARCH_DELAY_MS = 150;
/** A search of the records that takes longer than this says it's under way, where other results already stand. */
const SLOW_MS = 1000;
/** The records listed here; the rest are a page away. */
const RECORD_LIMIT = 4;

interface FoundClient {
  id: string;
  name: string;
  numbers?: string[];
}
interface FoundMatter {
  id: string;
  number: string;
  name: string;
  clientName: string;
}
interface FoundRecords {
  chats: RecentChat[];
  clients: FoundClient[];
  matters: FoundMatter[];
}
const NO_RECORDS: FoundRecords = { chats: [], clients: [], matters: [] };

async function search<T>(url: string, key: string, q: string, signal: AbortSignal): Promise<T[]> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q }),
    signal,
  });
  if (!res.ok) return [];
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const list = body?.[key];
  return Array.isArray(list) ? (list as T[]) : [];
}

/**
 * A signed-in member's chats (chat on), and the firm's clients and matters (firm database on), for what is
 * typed: over the routes the app already has, read as the member (walls apply). A visitor asks for nothing.
 */
function RecordSearch({ query, nav, onFound }: { query: string; nav: ShellNav; onFound: (found: FoundRecords) => void }) {
  const viewer = useViewerOrNull();
  const chatsOn = nav.chatOn === true && viewer !== null;
  const crmOn = nav.foundation === true && viewer !== null;
  const chats = useRecentChats(CHAT_LIMIT, { enabled: chatsOn });
  const q = query.trim();
  const [records, setRecords] = useState<{ q: string; clients: FoundClient[]; matters: FoundMatter[] }>({ q: "", clients: [], matters: [] });

  useEffect(() => {
    // A blank or wildcard-only box asks for nothing (the search routes read "*" as "everything").
    if (!crmOn || !q.replace(/[\s*]/g, "")) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      Promise.all([
        search<FoundClient>("/api/crm/clients/search", "clients", q, controller.signal),
        search<FoundMatter>("/api/crm/matters/search", "matters", q, controller.signal),
      ])
        .then(([clients, matters]) => setRecords({ q, clients, matters }))
        .catch(() => undefined);
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [crmOn, q]);

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matchedChats = words.length
    ? chats.filter((c) => words.every((w) => (c.title ?? "").toLowerCase().includes(w)))
    : [];
  const current = crmOn && records.q === q ? records : { clients: [], matters: [] };
  const found: FoundRecords = words.length
    ? { chats: matchedChats.slice(0, 8), clients: current.clients, matters: current.matters }
    : NO_RECORDS;
  const key = JSON.stringify([found.chats.map((c) => c.id), found.clients.map((c) => c.id), found.matters.map((m) => m.id)]);
  useEffect(() => {
    onFound(found);
    // `key` stands for `found`: a new list only when what was found changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onFound]);
  return null;
}

function GroupName({ children }: { children: React.ReactNode }) {
  return <div className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted">{children}</div>;
}

function PaletteBody({ close }: { close: () => void }) {
  const router = useRouter();
  const { startChat, nav, openShortcuts } = useShell();
  const [query, setQuery] = useState("");
  // Chats, clients and matters found for what is typed (RecordSearch); documents are `found`, below.
  const [records, setRecords] = useState<FoundRecords>(NO_RECORDS);
  // The row the arrows or the pointer chose, by its id: what's found later can come in above it. None: the first.
  const [picked, setPicked] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const commands = useMemo<Command[]>(
    () => [
      {
        id: "new",
        group: "Actions",
        label: "New chat",
        art: <SquarePen />,
        shortcut: "⌘⇧O",
        run: () => startChat(),
      },
      {
        id: "draft",
        group: "Actions",
        label: "Draft a document",
        art: <PenLine />,
        run: () => startChat("Draft "),
      },
      {
        id: "cite",
        group: "Actions",
        label: "Check the citations in a brief",
        art: <Scale />,
        run: () => startChat("Check the citations in "),
      },
      {
        id: "shortcuts",
        group: "Actions",
        label: "Keyboard shortcuts",
        art: <Keyboard />,
        shortcut: "?",
        run: () => openShortcuts(),
      },
      {
        id: "help",
        group: "Actions",
        label: "Help: how do I…",
        art: <CircleQuestionMark />,
        run: () => void window.open(helpHref(window.location.pathname), "_blank", "noopener"),
      },
      ...MODULES.map<Command>((m) => ({
        id: `go-${m.slug}`,
        group: "Go to",
        label: m.label,
        art: <ProductLogo product={m.product} size={18} />,
        run: () => router.push(`/${m.slug}`),
      })),
    ],
    [router, startChat, openShortcuts],
  );

  // Documents are found by the server, by title and by their text: at most five, after a short pause. Only for a
  // signed-in member: a visitor has no documents, and the search would be sent to sign in.
  const [found, setFound] = useState<{ q: string; docs: PaletteDoc[] } | null>(null);
  const signedIn = useViewerOrNull() !== null;
  const term = query.trim();
  useEffect(() => {
    if (!term || !signedIn) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/docs/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ q: term }),
        signal: controller.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ docs: PaletteDoc[] }>) : null))
        .then((body) => body && setFound({ q: term, docs: body.docs }))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, signedIn]);

  const inMessages = useFoundInMessages(query);
  // Matters' records, by what their pages say. The longest of the searches, so none of the others waits for it.
  const [pages, setPages] = useState<{ q: string; answer: FoundPages | NoAnswer } | null>(null);
  const [slow, setSlow] = useState("");
  const recordsOn = signedIn && nav?.foundation === true && term.length >= 2;
  useEffect(() => {
    if (!recordsOn) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void askRecords({ q: term, limit: RECORD_LIMIT }, controller.signal).then((answer) => {
        if (answer) setPages({ q: term, answer });
      });
    }, SEARCH_DELAY_MS);
    const waiting = setTimeout(() => setSlow(term), SEARCH_DELAY_MS + SLOW_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(waiting);
      controller.abort();
    };
  }, [term, recordsOn]);
  const answer = pages?.q === term ? pages.answer : null;
  const onPages = typeof answer === "object" ? answer : null;
  // Said under the records: that none is listed isn't proof that none has the words.
  const recordsNote = !recordsOn ? null : onPages ? notCovered(onPages.unread) : typeof answer === "string" ? NO_ANSWER[answer] : null;
  const searching = recordsOn && answer === null;

  const meetings = useFoundMeetings(query);
  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const meetingRow = (m: FoundMeeting, group: Command["group"]): Command => ({
      id: `meeting-${m.id}`,
      group,
      label: m.title,
      detail: m.detail,
      art: <ProductLogo product="meetings" size={18} />,
      run: () => router.push(`/meetings/${encodeURIComponent(m.id)}`),
    });
    const places = (inMessages ?? []).map<Command>((p) => ({ ...p, id: `messages-${p.id}`, group: "Messages" }));
    if (!words.length)
      return [...places, ...commands.filter((c) => c.group !== "Clients" && c.group !== "Matters")];
    const matches = commands.filter((c) => {
      const hay = `${c.label} ${c.detail ?? ""} ${c.group}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    // What the server found already matched (a client by a matter number too); they go first.
    const recordRows: Command[] = [
      ...places,
      ...records.chats.map<Command>((c) => ({
        id: `chat-${c.id}`,
        group: "Chats",
        label: c.title ?? "Untitled chat",
        art: <MessageSquare />,
        run: () => router.push(`/chats/${encodeURIComponent(c.id)}`),
      })),
      ...records.clients.map<Command>((c) => ({
        id: `client-${c.id}`,
        group: "Clients",
        label: c.name,
        detail: c.numbers?.length ? c.numbers.join(", ") : undefined,
        art: <ProductLogo product="clients" size={18} />,
        run: () => router.push(`/clients/${encodeURIComponent(c.id)}`),
      })),
      ...records.matters.map<Command>((m) => ({
        id: `matter-${m.id}`,
        group: "Matters",
        label: m.name,
        detail: [m.number, m.clientName].filter(Boolean).join(" · "),
        art: <ProductLogo product="matters" size={18} />,
        run: () => router.push(`/matters/${encodeURIComponent(m.id)}`),
      })),
      ...meetings.filter((m) => m.byTitle).map((m) => meetingRow(m, "Meetings")),
    ];
    const docs = (found?.q === term ? found.docs : []).map<Command>((d) => ({
      id: `doc-${d.id}`,
      group: "Documents",
      label: d.title,
      detail: d.filing,
      art: <ProductLogo product="docs" size={18} />,
      run: () => router.push(`/docs/${d.id}`),
    }));
    const shown = onPages?.records ?? [];
    const paged = shown.map<Command>((r) => {
      const best = r.best[0];
      const page = best?.page ?? null;
      return {
        id: `record-${r.id}`,
        group: "Records",
        label: r.name,
        detail: [page ? `Page ${page}` : null, best?.unshown ? NOT_ON_PAGE : null, `${r.matter.number} ${r.matter.name}`].filter(Boolean).join(" · "),
        art: <FileText />,
        run: () => router.push(recordHref(r.matter.id, r.id, page, term)),
      };
    });
    // Each row here is one page of one record: with more to see, the page that shows them all.
    if (onPages && (onPages.total > shown.length || onPages.pages > shown.filter((r) => r.pages).length))
      paged.push({ id: "records-all", group: "Records", label: "See every match", detail: foundText(onPages), art: <FileSearch />, run: () => router.push(`/matters/records${findHash(term)}`) });
    // What's found by its text sits before the places to go to, and after the actions: notes and documents say "draft a
    // document" too, and Enter on that is to start one.
    const byText = [...meetings.filter((m) => !m.byTitle).map((m) => meetingRow(m, "Meeting notes")), ...docs, ...paged];
    const at = matches.findIndex((c) => c.group === "Go to");
    return at < 0 ? [...recordRows, ...matches, ...byText] : [...recordRows, ...matches.slice(0, at), ...byText, ...matches.slice(at)];
  }, [commands, found, inMessages, meetings, onPages, query, records, router, term]);

  const index = Math.max(0, results.findIndex((c) => c.id === picked));
  // After the records, or where they'd be: before the places to go to.
  const lastRecord = results.findLastIndex((c) => c.group === "Records");
  const places = results.findIndex((c) => c.group === "Go to");
  const noteAt = lastRecord >= 0 ? lastRecord + 1 : places >= 0 ? places : results.length;
  // Beside other results only once it has taken a while, or it would come and go with each letter typed.
  const said = recordsNote ?? (searching && (results.length === 0 || slow === term) ? "Searching…" : null);
  const note = said ? (
    <>
      {lastRecord < 0 ? <GroupName>Records</GroupName> : null}
      <p className="px-2.5 py-1.5 text-sm text-muted">{said}</p>
    </>
  ) : null;

  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };

  const move = (to: number) => {
    const next = (to + results.length) % Math.max(1, results.length);
    setPicked(results[next]?.id ?? null);
    scrollWithin(listRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`), { block: "nearest" });
  };

  return (
    <>
      {nav?.chatOn || nav?.foundation ? (
        <Suspense fallback={null}>
          <RecordSearch query={query} nav={nav} onFound={setRecords} />
        </Suspense>
      ) : null}
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search aria-hidden className="size-4 shrink-0 text-icon" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={results[index] ? `palette-${results[index].id}` : undefined}
          aria-label={`Search ${inMessages ? "conversations, " : ""}chats, clients, matters, meetings, records and actions`}
          placeholder={`Search ${inMessages ? "conversations, " : ""}chats, clients, matters, meetings, records, or type an action`}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              move(index + 1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              move(index - 1);
            } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (results.length) run(results[index]);
              else if (query.trim()) {
                // Nothing to open, so treat it as a question for Spector.
                close();
                startChat(query.trim());
              }
            }
          }}
          className="h-13 min-w-0 flex-1 bg-transparent text-md text-ink outline-none placeholder:text-faint focus-visible:outline-none"
        />
        <Kbd>Esc</Kbd>
      </div>

      <div
        ref={listRef}
        id="palette-list"
        role="listbox"
        aria-label="Results"
        className="scroll-quiet min-h-0 flex-1 overflow-y-auto p-1.5"
      >
        {results.length === 0 ? (
          <>
            {note}
            <p className="px-3 py-8 text-center text-sm text-muted">
              {recordsOn && !onPages ? null : "Nothing matches. "}Press <Kbd className="bg-surface">Enter</Kbd> to ask Spector in a new
              chat.
            </p>
          </>
        ) : (
          results.map((c, i) => {
            const header = i === 0 || results[i - 1]!.group !== c.group ? c.group : null;
            return (
              <div key={c.id}>
                {i === noteAt ? note : null}
                {header ? <GroupName>{header}</GroupName> : null}
                <div
                  id={`palette-${c.id}`}
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onPointerMove={() => i !== index && setPicked(c.id)}
                  onClick={() => run(c)}
                  className={clsx(
                    "flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-sm text-ink",
                    i === index && "bg-surface",
                  )}
                >
                  <span
                    aria-hidden
                    className="flex size-[18px] shrink-0 items-center justify-center text-icon [&>svg]:size-4"
                  >
                    {c.art}
                  </span>
                  <span className="truncate">{c.label}</span>
                  {c.detail ? <span className="truncate text-muted">{c.detail}</span> : null}
                  <span className="flex-1" />
                  {c.shortcut ? <Kbd>{c.shortcut}</Kbd> : null}
                  {i === index ? (
                    <CornerDownLeft aria-hidden className="size-3.5 shrink-0 text-icon" />
                  ) : null}
                </div>
              </div>
            );
          })
        )}
        {results.length > 0 && noteAt === results.length ? note : null}
      </div>
      <p role="status" className="sr-only">
        {recordsNote ?? (searching && slow === term ? "Searching…" : null)}
      </p>
      <div
        aria-hidden
        className="flex items-center gap-4 border-t border-line px-3.5 py-2 text-xs text-muted"
      >
        <span className="flex items-center gap-1.5">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> to move
        </span>
        <span className="flex items-center gap-1.5">
          <Kbd>↵</Kbd> to open
        </span>
        <span className="ml-auto">Type a question to ask Spector</span>
      </div>
    </>
  );
}
