"use client";

import { IconButton, TooltipProvider } from "@/components/ui";
import { cn } from "@/lib/cn";
import { usePersistentState } from "@/lib/use-persistent-state";
import { PanelRight, PanelRightClose } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  PREVIEW_FOCUS_SELECTOR,
  PREVIEW_TITLE_SELECTOR,
  PreviewPanel,
  type PreviewContent,
} from "./check-preview-panel";
import type { NavFeatures } from "./nav";
import { PreviewContext, type PreviewState } from "./preview-state";
import { clampWidth, ResizeHandle } from "./resize-handle";
import { ShellContext } from "./shell-context";
import { TopBarActions, TopBarCrumbs } from "./top-bar-crumbs";
import { useIsWide, useViewportWidth } from "./use-layout";

export const PREVIEW_MIN_WIDTH = 320;
export const PREVIEW_MAX_WIDTH = 720;
export const PREVIEW_DEFAULT_WIDTH = 440;
/** localStorage: "open" or "closed", the person's last choice for the side panel; unset until they choose. */
export const PREVIEW_OPEN_KEY = "spector:preview-open";
/** The chat column never gets narrower than this when the preview is dragged wider. */
const CHAT_MIN_WIDTH = 420;
/** The shell's open rail and its gutter, which the preview can't take. */
const RAIL_ALLOWANCE = 260;

export interface AppFrameProps {
  /** From `usePreviewState()` in the page. Also available to everything inside as `usePreview()`. */
  preview: PreviewState;
  /** What the server allows (`navFeatures(env)`), kept for the pages that pass it on. */
  nav?: NavFeatures;
  /** Changes when the run on screen starts or settles, so the rail's Recent is fetched again. */
  recentKey?: string;
  /** The page's title: the document's name, "New check", the chat's title or the page's name. */
  title: string;
  /**
   * Where the title shows. "page" (default): a heading at the top of the page. "bar": in the shell's top bar,
   * as a chat's title is, with the page's h1 for screen readers only.
   */
  titleIn?: "page" | "bar";
  /** The first screen says what it is (the greeting), so its title is for screen readers only. */
  hideTitle?: boolean;
  /**
   * The preview tabs' contents; a tab left out shows its empty state. Left out entirely: the page has no
   * preview, so there is no preview region and no panel button.
   */
  previewContent?: PreviewContent;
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
 * A page inside the shell's frame (rail, top bar): the page's heading and content, and, for chat and checks,
 * the check's preview. At 1024px and wider the preview sits beside the content, resizable, its width
 * remembered; below that it is a sheet from the right. Opening it moves focus in only when the person asked;
 * closing it returns focus to the control that opened it.
 */
export function AppFrame({
  preview,
  recentKey,
  title,
  titleIn = "page",
  hideTitle = false,
  previewContent,
  children,
  announcement = "",
}: AppFrameProps) {
  const wide = useIsWide();
  const viewport = useViewportWidth();
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const [storedWidth, setStoredWidth] = usePersistentState(
    "spector:preview-width",
    String(PREVIEW_DEFAULT_WIDTH),
  );
  const hasPreview = previewContent !== undefined;
  const previewId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  // The rail's Recent is the shell's: a run that starts or settles asks it to fetch again.
  const refreshRecent = useContext(ShellContext)?.refreshRecent;
  useEffect(() => {
    if (recentKey) refreshRecent?.(recentKey);
  }, [recentKey, refreshRecent]);

  const maxWidth = Math.max(
    PREVIEW_MIN_WIDTH,
    Math.min(PREVIEW_MAX_WIDTH, viewport - RAIL_ALLOWANCE - CHAT_MIN_WIDTH),
  );
  const width = clampWidth(
    Number(storedWidth) || PREVIEW_DEFAULT_WIDTH,
    PREVIEW_MIN_WIDTH,
    maxWidth,
  );

  // The panel's open or closed choice is remembered (PREVIEW_OPEN_KEY). Closed by the person, the panel stays
  // closed when a page would open it on its own (a first citation, say); a click on a citation still opens it.
  // Left open, it opens again on the next page that has one.
  const [openChoice, setOpenChoice] = usePersistentState(PREVIEW_OPEN_KEY, "auto");
  const heldClosed = openChoice === "closed" && !preview.openedByUser;
  const { show } = preview;
  useEffect(() => {
    if (hasPreview && wide && openChoice === "open") show();
  }, [hasPreview, wide, openChoice, show]);
  const closeByPerson = () => {
    setOpenChoice("closed");
    preview.close();
  };

  // On a phone the preview is modal, so it only opens when the person asked for it.
  const sheetOpen = hasPreview && !wide && preview.open && preview.openedByUser;
  const panelOpen = hasPreview && wide && preview.open && !heldClosed;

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
      focusIfPresent(
        panel?.querySelector<HTMLElement>(PREVIEW_FOCUS_SELECTOR) ??
          panel?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR),
      );
    }
    if (!panelOpen && wasOpen.current) returnFocus();
    wasOpen.current = panelOpen;
    // returnFocus reads refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelOpen, wide, preview.openedByUser]);

  const previewPanel = (inSheet: boolean) => (
    <PreviewPanel
      tab={preview.tab}
      onTabChange={preview.setTab}
      onClose={closeByPerson}
      content={previewContent ?? {}}
      inSheet={inSheet}
    />
  );
  const shown = wide ? panelOpen : sheetOpen;
  const inBar = titleIn === "bar";

  return (
    <PreviewContext.Provider value={preview}>
      {/* Its own provider too, so a page's tips and citation cards work wherever the frame is rendered. */}
      <TooltipProvider>
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
        {inBar && title && !hideTitle ? (
          <TopBarCrumbs>
            <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
              {title}
            </li>
          </TopBarCrumbs>
        ) : null}
        {hasPreview ? (
          <TopBarActions>
            <IconButton
              ref={toggleRef}
              label={shown ? "Hide preview" : "Show preview"}
              aria-expanded={shown}
              aria-controls={panelOpen ? previewId : undefined}
              onClick={() => {
                if (wide) setOpenChoice(shown ? "closed" : "open");
                if (wide && heldClosed) preview.show(undefined, { user: true });
                else if (!wide && preview.open && !sheetOpen) preview.show(undefined, { user: true });
                else preview.toggle();
              }}
            >
              {shown ? <PanelRightClose /> : <PanelRight />}
            </IconButton>
          </TopBarActions>
        ) : null}

        <div className="flex min-h-0 flex-1">
          <div data-frame-content="" className="flex min-w-0 flex-1 flex-col">
            {inBar || hideTitle ? (
              <h1 className="sr-only">{title}</h1>
            ) : (
              <div className="mx-auto w-full max-w-[1100px] px-4 pt-4 sm:px-6 sm:pt-6">
                <h1 className="text-xl font-semibold text-ink">{title}</h1>
              </div>
            )}
            {children}
          </div>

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
                    closeByPerson();
                  }
                }}
                className="flex shrink-0 flex-col border-l border-line bg-paper"
                style={{ width: dragWidth ?? width }}
              >
                {previewPanel(false)}
              </aside>
            </>
          ) : null}
        </div>

        {wide || !hasPreview ? null : (
          <RadixDialog.Root
            open={sheetOpen}
            onOpenChange={(open) =>
              open ? preview.show(undefined, { user: true }) : preview.close()
            }
          >
            <RadixDialog.Portal>
              <RadixDialog.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-[rgb(14_20_34/0.24)] animate-fade" />
              <RadixDialog.Content
                aria-describedby={undefined}
                className={cn(
                  "fixed inset-y-0 right-0 z-[var(--z-modal)] flex w-full max-w-md flex-col bg-paper shadow-modal outline-none animate-sheet",
                )}
                onOpenAutoFocus={(e) => {
                  const sheet = e.currentTarget as HTMLElement | null;
                  const heading =
                    sheet?.querySelector<HTMLElement>(PREVIEW_FOCUS_SELECTOR) ??
                    sheet?.querySelector<HTMLElement>(PREVIEW_TITLE_SELECTOR);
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
              </RadixDialog.Content>
            </RadixDialog.Portal>
          </RadixDialog.Root>
        )}
      </TooltipProvider>
    </PreviewContext.Provider>
  );
}
