"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chat, ContextRef } from "@/lib/sample-data";
import { usePersistentState } from "@/lib/use-persistent-state";
import { TooltipProvider } from "../ui";
import { CommandPalette } from "./command-palette";
import { PreviewPanel } from "./preview-panel";
import { Rail } from "./rail";
import {
  ShellContext,
  type NotifyOptions,
  type PreviewState,
  type PreviewTab,
  type Seed,
  type ShellApi,
  type ShellNav,
} from "./shell-context";
import { Toasts, type Toast } from "./toasts";
import { TopBar } from "./top-bar";

const CLOSED: PreviewState = { open: false, tab: "document", nonce: 0 };
const NO_SHELL_NAV: ShellNav = { checksOn: false, history: false };

/** A fresh number for each preview request (see PreviewState.nonce). */
let nonceCounter = 0;
const bump = () => ++nonceCounter;

/**
 * The app frame: rail, top bar, the page, and the preview on the right.
 *
 * Shortcuts: ⌘K search, ⌘⇧O new chat, ⌘. preview, / jumps to the composer, Esc closes the preview.
 */
export function Shell({
  children,
  nav = NO_SHELL_NAV,
}: {
  children: React.ReactNode;
  nav?: ShellNav;
}) {
  const router = useRouter();
  const [recentKey, refreshRecent] = useState("");

  const [railMode, setRailMode] = usePersistentState("spector:rail", "open");
  const [drawer, setDrawer] = useState(false);
  const [chat, setChatState] = useState<Chat | undefined>(undefined);
  const [preview, setPreview] = useState<PreviewState>(CLOSED);
  const [seed, setSeed] = useState<Seed>({ text: "", refs: [], key: 0 });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const [contextJson, setContextJson] = usePersistentState("spector:client-context", "{}");

  const clientContext = useMemo<Record<string, string[]>>(() => {
    try {
      return JSON.parse(contextJson) as Record<string, string[]>;
    } catch {
      return {};
    }
  }, [contextJson]);

  // Each toast times itself out (see Toasts); one that can be undone waits while it's pointed at.
  const notify = useCallback((text: string, options?: NotifyOptions) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-2), { id, text, tone: options?.tone, undo: options?.undo }]);
  }, []);
  const dismissToast = useCallback(
    (id: number) => setToasts((t) => t.filter((x) => x.id !== id)),
    [],
  );
  const undoToast = useCallback(async (toast: Toast) => {
    const undo = toast.undo;
    if (!undo || toast.undoing) return;
    const set = (next: Partial<Toast>) =>
      setToasts((all) => all.map((t) => (t.id === toast.id ? { ...t, ...next } : t)));
    set({ undoing: true });
    let undone: boolean | string = false;
    try {
      undone = await undo.run();
    } catch {
      undone = false;
    }
    // Undone, it says so and can't be undone again; if not, Undo stays to try again.
    set(
      undone
        ? { text: typeof undone === "string" ? undone : undo.done, tone: "ok", undo: undefined, undoing: false }
        : { text: "Couldn't undo. Try again.", tone: "danger", undoing: false },
    );
  }, []);

  const setChat = useCallback((next: Chat | undefined) => {
    setChatState(next);
    // A chat with a draft opens on it, the way Manus shows its computer: the work is the point.
    // Only where there's room for both side by side; on smaller screens it would cover the answer.
    // Anything else starts with the preview closed, so plain answers get the whole width.
    const split = typeof window !== "undefined" && window.matchMedia("(min-width: 1280px)").matches;
    setPreview(
      next?.previewOnOpen && split
        ? { open: true, tab: next.previewOnOpen, nonce: bump() }
        : CLOSED,
    );
  }, []);

  const openPreview = useCallback((tab: PreviewTab, at?: { source?: number; clause?: string }) => {
    setPreview((p) => ({
      ...p,
      open: true,
      tab,
      source: at?.source,
      clause: at?.clause,
      nonce: bump(),
    }));
  }, []);

  const openRecord = useCallback((record: ContextRef) => {
    setPreview((p) => ({ ...p, open: true, tab: "record", record, nonce: bump() }));
  }, []);

  const closePreview = useCallback(() => setPreview((p) => ({ ...p, open: false })), []);

  const dismissTab = useCallback(
    (tab: "record" | "send") => {
      setPreview((p) => {
        const record = tab === "record" ? undefined : p.record;
        const back: PreviewTab | null = chat?.doc
          ? "document"
          : chat
            ? "sources"
            : record
              ? "record"
              : null;
        return back
          ? { ...p, record, tab: back, open: true, nonce: bump() }
          : { ...p, record, open: false };
      });
    },
    [chat],
  );

  const previewAvailable = Boolean(chat || preview.record);

  const togglePreview = useCallback(() => {
    setPreview((p) => {
      if (p.open) return { ...p, open: false };
      if (!previewAvailable) return p;
      // Reopen where the lawyer left it, or on the most useful tab for this chat.
      const tab: PreviewTab = p.tab === "record" && !p.record ? "document" : p.tab;
      const fallback: PreviewTab = chat?.doc ? "document" : chat ? "sources" : "record";
      const valid =
        (tab === "document" && chat?.doc) ||
        ((tab === "sources" || tab === "steps") && chat) ||
        (tab === "record" && p.record);
      return { ...p, open: true, tab: valid ? tab : fallback, nonce: bump() };
    });
  }, [chat, previewAvailable]);

  const startChat = useCallback(
    (text = "", refs: ContextRef[] = []) => {
      setSeed({ text, refs, key: Date.now() });
      setDrawer(false);
      // Home is the composer; the seed's text starts it there.
      if (window.location.pathname !== "/") router.push("/");
      requestAnimationFrame(() => document.getElementById("composer-input")?.focus());
    },
    [router],
  );

  const saveToClient = useCallback(
    (clientId: string, text: string) => {
      const items = clientContext[clientId] ?? [];
      if (items.includes(text)) return;
      setContextJson(JSON.stringify({ ...clientContext, [clientId]: [...items, text] }));
    },
    [clientContext, setContextJson],
  );

  const forgetFromClient = useCallback(
    (clientId: string, index: number) => {
      const items = (clientContext[clientId] ?? []).filter((_, i) => i !== index);
      setContextJson(JSON.stringify({ ...clientContext, [clientId]: items }));
    },
    [clientContext, setContextJson],
  );

  const markSent = useCallback((chatId: string) => setSent((s) => new Set(s).add(chatId)), []);

  const closeDrawer = useCallback(() => setDrawer(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (mod && e.shiftKey && key === "o") {
        e.preventDefault();
        startChat();
      } else if (mod && key === ".") {
        e.preventDefault();
        togglePreview();
      } else if (e.key === "/" && !mod && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          !target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog']")
        ) {
          e.preventDefault();
          document.getElementById("composer-input")?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startChat, togglePreview]);

  const api: ShellApi = {
    chat,
    setChat,
    preview,
    openPreview,
    openRecord,
    dismissTab,
    closePreview,
    togglePreview,
    previewAvailable,
    seed,
    startChat,
    notify,
    clientContext,
    saveToClient,
    forgetFromClient,
    sent,
    markSent,
    openPalette: () => setPaletteOpen(true),
    nav,
    recentKey,
    refreshRecent,
    signOut: () => {
      // A full page load, so nothing read as this person stays in the tab's memory for the next.
      void fetch("/auth/sign-out", { method: "POST" }).finally(() =>
        window.location.replace("/sign-in"),
      );
    },
  };

  return (
    <ShellContext.Provider value={api}>
      <TooltipProvider>
        {/* The desk: the rail sits on it, and the work sits on paper panels with a gutter around them. */}
        <div className="flex h-dvh overflow-hidden bg-desk">
          <a
            href="#content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow-float"
          >
            Skip to content
          </a>
          <Rail
            collapsed={railMode === "collapsed"}
            onToggle={() => setRailMode(railMode === "collapsed" ? "open" : "collapsed")}
            drawerOpen={drawer}
            onDrawerClose={() => setDrawer(false)}
          />
          <main
            id="content"
            tabIndex={-1}
            className="flex min-w-0 flex-1 flex-col overflow-hidden outline-none bg-paper md:my-[var(--gutter)] md:mr-[var(--gutter)] md:rounded-lg md:border md:border-line md:shadow-xs"
          >
            <TopBar onOpenMenu={() => setDrawer(true)} />
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          </main>
          <PreviewPanel />
        </div>
        {/* Leaving a page closes the drawer on phones. An open record stays, so it can travel into a new chat. */}
        <Suspense fallback={null}>
          <OnNavigate run={closeDrawer} />
        </Suspense>
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        <Toasts toasts={toasts} onDismiss={dismissToast} onUndo={undoToast} />
      </TooltipProvider>
    </ShellContext.Provider>
  );
}

/** Runs `run` after each move to another page. It reads the address, so it sits in its own boundary. */
function OnNavigate({ run }: { run: () => void }) {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    run();
  }, [pathname, run]);
  return null;
}
