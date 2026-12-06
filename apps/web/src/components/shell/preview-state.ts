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
  /** The citation the Sources tab shows, or null. */
  selectedCitationId: string | null;
  /**
   * Opens the preview on `tab` (default: the tab it was on). An automatic open (no `user`) never closes
   * the preview or takes it back from the person, however late it arrives.
   */
  show: (tab?: PreviewTab, options?: ShowOptions) => void;
  /** Closes it. Focus goes back to the control that opened it (AppFrame does this). */
  close: () => void;
  /** The header's Show/Hide preview button. Always counts as the person asking. */
  toggle: () => void;
  setTab: (tab: PreviewTab) => void;
  /**
   * Picks the citation the Sources tab shows. Doesn't open anything: a citation chip calls
   * `selectCitation(id)` then `show("sources", { user: true })`.
   */
  selectCitation: (id: string | null) => void;
  /** The element that had focus when the person opened the preview, cleared as it is read. AppFrame calls it on close. */
  takeOpener: () => HTMLElement | null;
}

interface State {
  open: boolean;
  tab: PreviewTab;
  openedByUser: boolean;
}

function focusedElement(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const active = document.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * The preview's open state and tab. Create it in the page, pass it to AppFrame. Every action is a
 * functional update, so the callbacks are stable and a late call from an old render can't undo a newer one.
 */
export function usePreviewState(initialTab: PreviewTab = "document"): PreviewState {
  const [state, setState] = useState<State>({ open: false, tab: initialTab, openedByUser: false });
  const [selectedCitationId, setSelectedCitationId] = useState<string | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  const show = useCallback((next?: PreviewTab, { user = false }: ShowOptions = {}) => {
    if (user) opener.current = focusedElement();
    setState((prev) => ({
      open: true,
      tab: next ?? prev.tab,
      openedByUser: user || (prev.open && prev.openedByUser),
    }));
  }, []);

  const close = useCallback(() => setState((prev) => (prev.open ? { ...prev, open: false } : prev)), []);

  const toggle = useCallback(() => {
    // Read before the update: closing returns focus here, opening remembers it as the opener.
    const focused = focusedElement();
    setState((prev) => {
      if (prev.open) return { ...prev, open: false };
      return { ...prev, open: true, openedByUser: true };
    });
    opener.current = focused;
  }, []);

  const setTab = useCallback((tab: PreviewTab) => setState((prev) => (prev.tab === tab ? prev : { ...prev, tab })), []);

  const takeOpener = useCallback(() => {
    const el = opener.current;
    opener.current = null;
    return el;
  }, []);

  return useMemo(
    () => ({ ...state, selectedCitationId, show, close, toggle, setTab, selectCitation: setSelectedCitationId, takeOpener }),
    [state, selectedCitationId, show, close, toggle, setTab, takeOpener],
  );
}

export const PreviewContext = createContext<PreviewState | null>(null);

/** The preview's controls, for anything inside AppFrame (e.g. a citation that opens its source). */
export function usePreview(): PreviewState {
  const value = useContext(PreviewContext);
  if (!value) throw new Error("usePreview must be used inside AppFrame");
  return value;
}
