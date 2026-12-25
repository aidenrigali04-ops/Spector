"use client";

import { usePathname, useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { forgetTab, usePersistentState } from "@/lib/use-persistent-state";
import { scopeFromRefs, scopeHref } from "@/lib/chat-scope";
import { Button, Dialog, TooltipProvider } from "../ui";
import { CommandPalette } from "./command-palette";
import { PreviewPanel } from "./preview-panel";
import { focusComposer } from "./focus-composer";
import { Rail } from "./rail";
import {
  ShellContext,
  type ContextRef,
  type NotifyOptions,
  type PreviewState,
  type Seed,
  type ShellApi,
  type ShellNav,
} from "./shell-context";
import { ShortcutsDialog, useShortcutsKey } from "./shortcuts-dialog";
import { Toasts, type Toast } from "./toasts";
import { TopBar } from "./top-bar";
import { forgetEverything } from "../docs/doc-keep";
import { forgetMessages, namesKept, UNSENT } from "../messages/kept";

const CLOSED: PreviewState = { open: false, tab: "record", nonce: 0 };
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
  const inMessages = usePathname().startsWith("/messages");
  const [drawer, setDrawer] = useState(false);
  const [preview, setPreview] = useState<PreviewState>(CLOSED);
  const [seed, setSeed] = useState<Seed>({ text: "", refs: [], key: 0 });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** What someone who's signing out wrote in Messages that would go with it, while they're asked. */
  const [unsent, setUnsent] = useState(0);
  useShortcutsKey(() => setShortcutsOpen(true));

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

  const openRecord = useCallback((record: ContextRef) => {
    setPreview((p) => ({ ...p, open: true, tab: "record", record, nonce: bump() }));
  }, []);

  const closePreview = useCallback(() => setPreview((p) => ({ ...p, open: false })), []);

  const dismissRecord = useCallback(
    () => setPreview((p) => ({ ...p, record: undefined, open: false })),
    [],
  );

  const previewAvailable = Boolean(preview.record);

  const togglePreview = useCallback(() => {
    setPreview((p) => (p.open ? { ...p, open: false } : p.record ? { ...p, open: true, nonce: bump() } : p));
  }, []);

  const startChat = useCallback(
    (text = "", refs: ContextRef[] = []) => {
      setSeed({ text, refs, key: Date.now() });
      setDrawer(false);
      // Home is the composer; the seed's text starts it there. Its client or matter goes in the address, so a reload or
      // Back keeps it (D1).
      const href = scopeHref(scopeFromRefs(refs));
      if (window.location.pathname + window.location.search !== href) router.push(href);
      requestAnimationFrame(() => focusComposer());
    },
    [router],
  );

  const clearSeed = useCallback(
    (key: number) =>
      setSeed((s) => (s.key === key && (s.text || s.refs.length) ? { text: "", refs: [], key } : s)),
    [],
  );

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
          !target?.isContentEditable &&
          !target?.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='dialog']")
        ) {
          e.preventDefault();
          focusComposer();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startChat, togglePreview]);

  const leave = async () => {
    setUnsent(0);
    // Until that's done they're signed in, and what this browser keeps for them is still theirs to send or save.
    const out = await fetch("/auth/sign-out", { method: "POST" }).then((r) => r.ok, () => false);
    if (!out) return notify("You’re still signed in. Check your connection and try again.", { tone: "danger" });
    // A full page load, so nothing read as this person stays in the tab's memory for the next, nor in its
    // storage; and no document or message they kept in this browser stays for the next person at this computer.
    forgetTab();
    forgetMessages();
    await forgetEverything();
    window.location.replace("/sign-in");
  };

  const api: ShellApi = {
    preview,
    openRecord,
    dismissRecord,
    closePreview,
    togglePreview,
    previewAvailable,
    seed,
    startChat,
    clearSeed,
    notify,
    openPalette: () => setPaletteOpen(true),
    openShortcuts: () => setShortcutsOpen(true),
    nav,
    recentKey,
    refreshRecent,
    signOut: (me) => {
      const waiting = namesKept(me, UNSENT).length;
      if (waiting) setUnsent(waiting);
      else void leave();
    },
  };

  return (
    <ShellContext.Provider value={api}>
      <TooltipProvider>
        {/* Full bleed: the rail on the desk, and the work on paper filling the rest of the window, a hairline between. */}
        <div data-app-frame className="fixed inset-0 flex overflow-clip bg-desk">
          <a
            href="#content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-toast)] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow-float"
          >
            Skip to content
          </a>
          <Rail
            // Messages has its own narrow rail beside the sidebar, so the app's rail shows icons only there.
            collapsed={railMode === "collapsed" || inMessages}
            onToggle={() => setRailMode(railMode === "collapsed" ? "open" : "collapsed")}
            drawerOpen={drawer}
            onDrawerClose={() => setDrawer(false)}
          />
          <main
            id="content"
            tabIndex={-1}
            className="flex min-w-0 flex-1 flex-col overflow-clip outline-none bg-paper md:border-l md:border-line"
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
        <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
        <Dialog
          open={unsent > 0}
          onOpenChange={(open) => !open && setUnsent(0)}
          title={unsent === 1 ? "Sign out and delete an unsent message?" : `Sign out and delete ${unsent} unsent messages?`}
          description={`${unsent === 1 ? "It’s only in this browser, so signing out deletes it. You’ll find it" : "They’re only in this browser, so signing out deletes them. You’ll find them"} in Messages, under Drafts & sent.`}
          footer={
            <>
              <Button onClick={() => setUnsent(0)}>Cancel</Button>
              <Button variant="destructive" onClick={() => void leave()}>
                Sign out
              </Button>
            </>
          }
        />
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
