"use client";

import { Button } from "@/components/ui-classic/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui-classic/dialog";
import { TooltipProvider } from "@/components/ui-classic/tooltip";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import { RECENT_LIMIT, useRecentChecks } from "@/lib/use-recent-checks";
import { useRecentChats } from "@/lib/use-recent-chats";
import { Menu, PanelRight, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { PREVIEW_FOCUS_SELECTOR, PREVIEW_TITLE_SELECTOR, PreviewPanel, type PreviewContent } from "./check-preview-panel";
import { PreviewContext, type PreviewState } from "./preview-state";
import { clampWidth, ResizeHandle } from "./resize-handle";
import { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_KEY, SIDEBAR_WIDTH } from "./layout-constants";
import { navItems, NO_FEATURES, type NavFeatures } from "./nav";
import { useMember } from "./member-block";
import { CollapseButton, Sidebar, type SidebarProps } from "./sidebar";
import { useHydrated, useIsWide, useViewportWidth } from "./use-layout";

export const PREVIEW_MIN_WIDTH = 320;
export const PREVIEW_MAX_WIDTH = 720;
export const PREVIEW_DEFAULT_WIDTH = 440;
/** The chat column never gets narrower than this when the preview is dragged wider. */
const CHAT_MIN_WIDTH = 420;

export interface AppFrameProps {
  /** From `usePreviewState()` in the page. Also available to everything inside as `usePreview()`. */
  preview: PreviewState;
  /** The sidebar's data and actions (its links come from `nav`). */
  sidebar?: Omit<SidebarProps, "items">;
  /**
   * What the server allows (`navFeatures(env)`, passed down by the page); picks the sidebar's links. With
   * `history` on, the sidebar's Recent list comes from the store.
   */
  nav?: NavFeatures;
  /** Changes when the run on screen starts or settles, so Recent is fetched again. */
  recentKey?: string;
  /** The header's title: the document's name, "New check", or the page's name. */
  title: string;
  /**
   * The first screen says what it is (the greeting), so its title is for screen readers only: the bar
   * shows no text there.
   */
  hideTitle?: boolean;
  /**
   * The preview tabs' contents; a tab left out shows its empty state. Left out entirely: the page has no
   * preview, so there is no preview region and no panel button.
   */
  previewContent?: PreviewContent;
  /** The chat column (ChatColumn). */
  children: ReactNode;
  /**
   * Said once in a polite live region: when a run finishes, reconnects or stops
   * (`useCheckSession().announcement`). Phase changes only, never progress ticks.
   */
  announcement?: string;
}


/** Puts focus on `el` if it is still on the page; true when it did. */
function focusIfPresent(el: HTMLElement | null | undefined): boolean {
  if (!el || !el.isConnected) return false;
  el.focus();
  return document.activeElement === el;
}

/**
 * The app's frame. At 1024px and wider: a collapsible sidebar (nav), the chat column (main) and a
 * resizable preview (complementary), its width remembered. Below 1024px: the sidebar is a drawer from
 * the left and the preview a sheet over the chat, each with a labelled close button. Opening the preview
 * moves focus into it only when the person asked; closing it returns focus to the control that opened it.
 */
export function AppFrame({
  preview,
  sidebar = {},
  nav = NO_FEATURES,
  recentKey,
  title,
  hideTitle = false,
  previewContent,
  children,
  announcement = "",
}: AppFrameProps) {
  const wide = useIsWide();
  const mounted = useHydrated();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const viewport = useViewportWidth();
  const [sidebarState, setSidebarState] = usePersistentState(SIDEBAR_KEY, "open");
  const [storedWidth, setStoredWidth] = usePersistentState("spector:preview-width", String(PREVIEW_DEFAULT_WIDTH));
  const [drawer, setDrawer] = useState(false);
  const { checksOn, history } = nav;
  const items = useMemo(() => navItems({ checksOn, history }), [checksOn, history]);
  // Below 1024px the drawer closes once the page changes (a link was followed, or Back).
  const pathname = usePathname();
  const [drawerPath, setDrawerPath] = useState(pathname);
  if (drawerPath !== pathname) {
    setDrawerPath(pathname);
    setDrawer(false);
  }
  const hasPreview = previewContent !== undefined;
  const fetched = useRecentChecks(undefined, { enabled: history && sidebar.recent === undefined, refresh: recentKey });
  // Chats are a member's (owner, 2026-12-06): a visitor's Recent holds their checks only.
  const member = useMember();
  const chatsOn = nav.chatOn === true && member !== null;
  const recentChats = useRecentChats(RECENT_LIMIT, { enabled: chatsOn, refresh: recentKey });
  const withChecks =
    sidebar.recent !== undefined || !history ? sidebar : { ...sidebar, recent: fetched.checks, recentFailed: fetched.failed, ready: (sidebar.ready ?? true) && fetched.ready };
  const sidebarProps = { ...(chatsOn ? { ...withChecks, recentChats } : withChecks), accounts: nav.foundation === true };
  const previewId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const collapsed = sidebarState === "collapsed";
  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;
  const maxWidth = Math.max(PREVIEW_MIN_WIDTH, Math.min(PREVIEW_MAX_WIDTH, viewport - sidebarWidth - CHAT_MIN_WIDTH));
  const width = clampWidth(Number(storedWidth) || PREVIEW_DEFAULT_WIDTH, PREVIEW_MIN_WIDTH, maxWidth);

  // On a phone the preview is modal, so it only opens when the person asked for it.
  const sheetOpen = hasPreview && !wide && preview.open && preview.openedByUser;
  const panelOpen = hasPreview && wide && preview.open;

  function returnFocus() {
    if (!focusIfPresent(preview.takeOpener())) focusIfPresent(toggleRef.current);
  }

  // The wide panel: focus moves in when the person opened it, and back out when it closes.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!wide) {
      wasOpen.current = false;
      return;
    }
    if (panelOpen && !wasOpen.current && preview.openedByUser) {
      const panel = panelRef.current;
      focusIfPresent(panel?.querySelector<HTMLElement>(PREVIEW_FOCUS_SELECTOR) ?? panel?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR));
    }
    if (!panelOpen && wasOpen.current) returnFocus();
    wasOpen.current = panelOpen;
    // returnFocus reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, wide, preview.openedByUser]);

  const closeDrawer = () => setDrawer(false);

  const previewPanel = (inSheet: boolean) => (
    <PreviewPanel tab={preview.tab} onTabChange={preview.setTab} onClose={preview.close} content={previewContent ?? {}} inSheet={inSheet} />
  );

  return (
    <PreviewContext.Provider value={preview}>
      <TooltipProvider>
        <div className="flex h-dvh overflow-hidden bg-background text-foreground">
          <a
            href="#content"
            className={cn(
              "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-control focus:bg-card",
              "focus:px-4 focus:py-2 focus:text-small focus:font-medium focus:shadow-float",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
            )}
          >
            Skip to content
          </a>

          <p aria-live="polite" className="sr-only">
            {announcement}
          </p>

          {wide ? (
            <div
              data-rail=""
              data-mounted={mounted ? "" : undefined}
              className={cn(
                "hidden shrink-0 overflow-hidden lg:block",
                // Animate only the person's own toggles, never the first paint.
                mounted && "transition-[width] duration-200 motion-reduce:transition-none",
              )}
              style={{ width: sidebarWidth }}
            >
              <Sidebar
                {...sidebarProps}
                items={items}
                collapsed={collapsed}
                action={<CollapseButton collapsed={collapsed} onToggle={() => setSidebarState(collapsed ? "open" : "collapsed")} />}
              />
            </div>
          ) : (
            <Sheet open={drawer} onOpenChange={setDrawer}>
              <SheetContent
                side="left"
                showClose={false}
                aria-describedby={undefined}
                className="w-[288px] max-w-[85vw] gap-0 p-0"
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  focusIfPresent(menuRef.current);
                }}
              >
                <SheetTitle className="sr-only">Menu</SheetTitle>
                <Sidebar
                  {...sidebarProps}
                  items={items}
                  onNavigate={closeDrawer}
                  action={
                    <SheetClose asChild>
                      <Button variant="ghost" size="icon" aria-label="Close menu" className="text-muted-foreground">
                        <X aria-hidden />
                      </Button>
                    </SheetClose>
                  }
                />
              </SheetContent>
            </Sheet>
          )}

          <main id="content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-hidden">
            {/* Full width, no rule (owner, 2026-12-06): the bar takes the page's background; the title sits at the left edge and the panel button, when the page has a panel, at the right. */}
            <header className="flex h-12 shrink-0 items-center px-4">
              <div className="flex w-full min-w-0 items-center gap-2">
                {/* In the server HTML at every width; CSS hides it from 1024px, where the rail is shown. */}
                <Button
                  ref={menuRef}
                  variant="ghost"
                  size="icon"
                  aria-label="Open menu"
                  aria-expanded={drawer}
                  onClick={() => setDrawer(true)}
                  className="-ml-2 lg:hidden"
                >
                  <Menu aria-hidden />
                </Button>
                <h1 className={cn("min-w-0 flex-1 truncate text-body font-semibold", hideTitle && "sr-only")}>{title}</h1>
                {hideTitle ? <div className="flex-1" /> : null}
                {hasPreview ? (
                  <Button
                    ref={toggleRef}
                    variant="ghost"
                    size="icon"
                    aria-label={preview.open && (wide || sheetOpen) ? "Hide preview" : "Show preview"}
                    aria-expanded={wide ? panelOpen : sheetOpen}
                    aria-controls={panelOpen ? previewId : undefined}
                    onClick={() => (!wide && preview.open && !sheetOpen ? preview.show(undefined, { user: true }) : preview.toggle())}
                    className="-mr-2 text-muted-foreground"
                  >
                    <PanelRight aria-hidden />
                  </Button>
                ) : null}
              </div>
            </header>
            {children}
          </main>

          {panelOpen ? (
            <>
              <ResizeHandle
                label="Resize preview"
                value={width}
                min={PREVIEW_MIN_WIDTH}
                max={maxWidth}
                controls={previewId}
                onChange={(px) => setStoredWidth(String(px))}
                onDrag={setDragWidth}
              />
              <aside
                ref={panelRef}
                id={previewId}
                aria-label="Preview"
                onKeyDown={(e) => {
                  // Escape closes the panel too, as it does the phone sheet.
                  if (e.key === "Escape" && !e.defaultPrevented) {
                    e.preventDefault();
                    preview.close();
                  }
                }}
                className="flex shrink-0 flex-col bg-card"
                style={{ width: dragWidth ?? width }}
              >
                {previewPanel(false)}
              </aside>
            </>
          ) : null}

          {wide || !hasPreview ? null : (
            <Sheet open={sheetOpen} onOpenChange={(open) => (open ? preview.show(undefined, { user: true }) : preview.close())}>
              <SheetContent
                side="right"
                showClose={false}
                aria-describedby={undefined}
                className="w-full max-w-md gap-0 p-0"
                onOpenAutoFocus={(e) => {
                  const sheet = e.currentTarget as HTMLElement | null;
                  const heading =
                    sheet?.querySelector<HTMLElement>(PREVIEW_FOCUS_SELECTOR) ?? sheet?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR);
                  if (heading) {
                    e.preventDefault();
                    heading.focus();
                  }
                }}
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  returnFocus();
                }}
              >
                {previewPanel(true)}
              </SheetContent>
            </Sheet>
          )}
        </div>
      </TooltipProvider>
    </PreviewContext.Provider>
  );
}
