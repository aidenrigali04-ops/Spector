"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

export type PreviewTab = "document" | "sources" | "steps";

export const PREVIEW_TABS: readonly { value: PreviewTab; label: string }[] = [
  { value: "document", label: "Document" },
  { value: "sources", label: "Sources" },
  { value: "steps", label: "Steps" },
];

export interface ShowOptions {
  /**
   * The person asked for it (a click or key press). Focus moves into the preview, and returns to the
   * control that had it when the preview closes. Without it the preview opens beside the chat (at 1024px
   * and wider only) and focus stays where it is.
   */
  user?: boolean;
}

export interface PreviewState {
  open: boolean;
  tab: PreviewTab;
  /** True when the person opened it (focus moved in); false when it opened on its own. */
  openedByUser: boolean;
  /** Opens the preview on `tab` (default: the tab it was on). */
  show: (tab?: PreviewTab, options?: ShowOptions) => void;
  /** Closes it. Focus goes back to the control that opened it (AppFrame does this). */
  close: () => void;
  /** The header's Show/Hide preview button. Always counts as the person asking. */
  toggle: () => void;
  setTab: (tab: PreviewTab) => void;
  /** The element that had focus when the person opened the preview, cleared as it is read. AppFrame calls it on close. */
  takeOpener: () => HTMLElement | null;
}

/** The preview's open state and tab. Create it in the page, pass it to AppFrame. */
export function usePreviewState(initialTab: PreviewTab = "document"): PreviewState {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<PreviewTab>(initialTab);
  const [openedByUser, setOpenedByUser] = useState(false);
  const opener = useRef<HTMLElement | null>(null);

  const show = useCallback((next?: PreviewTab, { user = false }: ShowOptions = {}) => {
    if (next) setTab(next);
    if (user) {
      const active = typeof document === "undefined" ? null : document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      setOpenedByUser(true);
    } else if (!open) {
      // Opening on its own leaves a preview the person already opened as theirs.
      setOpenedByUser(false);
    }
    setOpen(true);
  }, [open]);

  const close = useCallback(() => setOpen(false), []);

  const takeOpener = useCallback(() => {
    const el = opener.current;
    opener.current = null;
    return el;
  }, []);

  const toggle = useCallback(() => {
    if (open) setOpen(false);
    else show(undefined, { user: true });
  }, [open, show]);

  return useMemo(
    () => ({ open, tab, openedByUser, show, close, toggle, setTab, takeOpener }),
    [open, tab, openedByUser, show, close, toggle, takeOpener],
  );
}

export const PreviewContext = createContext<PreviewState | null>(null);

/** The preview's controls, for anything inside AppFrame (e.g. a citation that opens its source). */
export function usePreview(): PreviewState {
  const value = useContext(PreviewContext);
  if (!value) throw new Error("usePreview must be used inside AppFrame");
  return value;
}
