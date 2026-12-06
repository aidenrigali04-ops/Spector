"use client";

import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "@/components/ui/dialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Menu, PanelRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { PREVIEW_TITLE_SELECTOR, PreviewPanel, type PreviewContent } from "./preview-panel";
import { PreviewContext, type PreviewState } from "./preview-state";
import { clampWidth, ResizeHandle } from "./resize-handle";
import { CollapseButton, Sidebar, SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_WIDTH, type SidebarProps } from "./sidebar";
import { useIsWide, useViewportWidth } from "./use-layout";

export const PREVIEW_MIN_WIDTH = 320;
export const PREVIEW_MAX_WIDTH = 720;
export const PREVIEW_DEFAULT_WIDTH = 440;
/** The chat column never gets narrower than this when the preview is dragged wider. */
const CHAT_MIN_WIDTH = 420;

export interface AppFrameProps {
  /** From `usePreviewState()` in the page. Also available to everything inside as `usePreview()`. */
  preview: PreviewState;
  /** The sidebar's data and actions. */
  sidebar: SidebarProps;
  /** The chat header's title: the document's name, or "New check". */
  title: string;
  /** The preview tabs' contents; a tab left out shows its empty state. */
  previewContent: PreviewContent;
  /** The chat column (ChatColumn). */
  children: ReactNode;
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
export function AppFrame({ preview, sidebar, title, previewContent, children }: AppFrameProps) {
  const wide = useIsWide();
  const viewport = useViewportWidth();
  const [sidebarState, setSidebarState] = usePersistentState("spector:sidebar", "open");
  const [storedWidth, setStoredWidth] = usePersistentState("spector:preview-width", String(PREVIEW_DEFAULT_WIDTH));
  const [drawer, setDrawer] = useState(false);
  const previewId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const collapsed = sidebarState === "collapsed";
  const sidebarWidth = collapsed ? SIDEBAR_COLLAPSED_WIDTH : SIDEBAR_WIDTH;
  const maxWidth = Math.max(PREVIEW_MIN_WIDTH, Math.min(PREVIEW_MAX_WIDTH, viewport - sidebarWidth - CHAT_MIN_WIDTH));
  const width = clampWidth(Number(storedWidth) || PREVIEW_DEFAULT_WIDTH, PREVIEW_MIN_WIDTH, maxWidth);

  // On a phone the preview is modal, so it only opens when the person asked for it.
  const sheetOpen = !wide && preview.open && preview.openedByUser;
  const panelOpen = wide && preview.open;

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
      focusIfPresent(panelRef.current?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR));
    }
    if (!panelOpen && wasOpen.current) returnFocus();
    wasOpen.current = panelOpen;
    // returnFocus reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, wide, preview.openedByUser]);

  const newCheck = () => {
    setDrawer(false);
    sidebar.onNewCheck();
  };
  const openRecent = (id: string) => {
    setDrawer(false);
    sidebar.onOpenRecent(id);
  };

  const previewPanel = (inSheet: boolean) => (
    <PreviewPanel tab={preview.tab} onTabChange={preview.setTab} onClose={preview.close} content={previewContent} inSheet={inSheet} />
  );

  return (
    <PreviewContext.Provider value={preview}>
      <TooltipProvider>
        <div className="flex h-dvh overflow-hidden bg-background text-foreground">
          <a
            href="#content"
            className={cn(
              "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-control focus:bg-card",
              "focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:shadow-[0_0_0_1px_var(--border)]",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
            )}
          >
            Skip to content
          </a>

          {wide ? (
            <div
              className="hidden shrink-0 border-r border-border transition-[width] duration-200 motion-reduce:transition-none lg:block"
              style={{ width: sidebarWidth }}
            >
              <Sidebar
                {...sidebar}
                onNewCheck={newCheck}
                onOpenRecent={openRecent}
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
                  {...sidebar}
                  onNewCheck={newCheck}
                  onOpenRecent={openRecent}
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
            <header className="flex h-14 shrink-0 items-center gap-2 px-2 md:px-4">
              {wide ? null : (
                <Button ref={menuRef} variant="ghost" size="icon" aria-label="Open menu" aria-expanded={drawer} onClick={() => setDrawer(true)}>
                  <Menu aria-hidden />
                </Button>
              )}
              <h1 className="min-w-0 flex-1 truncate text-[15px] font-medium tracking-headline">{title}</h1>
              <Button
                ref={toggleRef}
                variant="ghost"
                size="icon"
                aria-label={preview.open && (wide || sheetOpen) ? "Hide preview" : "Show preview"}
                aria-expanded={wide ? panelOpen : sheetOpen}
                aria-controls={panelOpen ? previewId : undefined}
                onClick={() => (!wide && preview.open && !sheetOpen ? preview.show(undefined, { user: true }) : preview.toggle())}
              >
                <PanelRight aria-hidden />
              </Button>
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
                style={{ width }}
              >
                {previewPanel(false)}
              </aside>
            </>
          ) : null}

          {wide ? null : (
            <Sheet open={sheetOpen} onOpenChange={(open) => (open ? preview.show(undefined, { user: true }) : preview.close())}>
              <SheetContent
                side="right"
                showClose={false}
                aria-describedby={undefined}
                className="w-full max-w-md gap-0 p-0"
                onOpenAutoFocus={(e) => {
                  const heading = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR);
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
