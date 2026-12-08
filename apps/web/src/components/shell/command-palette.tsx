"use client";

import { clsx } from "clsx";
import { CornerDownLeft, FileText, PenLine, Scale, Search, SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MODULES } from "@/lib/modules";
import type { PaletteDoc } from "@/server/docs/record-queries";
import { ProductLogo } from "@/components/brand/logos";
import { Kbd } from "../ui";
import { useViewerOrNull } from "../viewer";
import { useShell } from "./shell-context";

interface Command {
  id: string;
  group: "Actions" | "Chats" | "Clients" | "Matters" | "Documents" | "Go to";
  label: string;
  detail?: string;
  /** A product logo for places, an icon for everything else. */
  art: React.ReactNode;
  shortcut?: string;
  run: () => void;
}

/** ⌘K: one box to find a chat, a client or a matter, start a task, or go anywhere. */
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

function PaletteBody({ close }: { close: () => void }) {
  const router = useRouter();
  const { startChat } = useShell();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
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
      ...MODULES.map<Command>((m) => ({
        id: `go-${m.slug}`,
        group: "Go to",
        label: m.label,
        art: <ProductLogo product={m.product} size={18} />,
        run: () => router.push(`/${m.slug}`),
      })),
    ],
    [router, startChat],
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

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length)
      return commands.filter((c) => c.group !== "Clients" && c.group !== "Matters");
    const matches = commands.filter((c) => {
      const hay = `${c.label} ${c.detail ?? ""} ${c.group}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    if (!found || found.q !== term) return matches;
    const docs = found.docs.map<Command>((d) => ({
      id: `doc-${d.id}`,
      group: "Documents",
      label: d.title,
      detail: d.filing,
      art: <FileText />,
      run: () => router.push(`/docs/${d.id}`),
    }));
    // Documents sit before the places to go to.
    const at = matches.findIndex((c) => c.group === "Go to");
    return at < 0
      ? [...matches, ...docs]
      : [...matches.slice(0, at), ...docs, ...matches.slice(at)];
  }, [commands, found, query, router, term]);

  const index = Math.min(active, Math.max(0, results.length - 1));

  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };

  const move = (to: number) => {
    const next = (to + results.length) % Math.max(1, results.length);
    setActive(next);
    listRef.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-line px-4">
        <Search aria-hidden className="size-4 shrink-0 text-icon" />
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={results[index] ? `palette-${results[index].id}` : undefined}
          aria-label="Search chats, clients, matters and actions"
          placeholder="Search chats, clients, matters, or type an action"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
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
          <p className="px-3 py-8 text-center text-sm text-muted">
            Nothing matches. Press <Kbd className="bg-surface">Enter</Kbd> to ask Spector in a new
            chat.
          </p>
        ) : (
          results.map((c, i) => {
            const header = i === 0 || results[i - 1]!.group !== c.group ? c.group : null;
            return (
              <div key={c.id}>
                {header ? (
                  <div className="px-2.5 pt-3 pb-1 text-xs font-medium text-muted">{header}</div>
                ) : null}
                <div
                  id={`palette-${c.id}`}
                  role="option"
                  aria-selected={i === index}
                  data-index={i}
                  onPointerMove={() => i !== index && setActive(i)}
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
      </div>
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
