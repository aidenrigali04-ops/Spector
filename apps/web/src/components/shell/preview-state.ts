"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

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
   * the preview or takes it back from the person, however late it arrives, and never switches away from
   * a tab the person is reading: it changes the tab only when the preview is closed or already on `tab`.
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
  /**
   * The person picked a citation (a chip, a problem row): selects it, opens the Sources tab as the person's
   * own action, and asks the Sources tab to move focus to that citation's heading.
   */
  openCitation: (id: string) => void;
  /** Bumped by each `openCitation`, so the Sources tab can react even when the same citation is picked again. */
  citationRequest: number;
  /** True once after `openCitation`: the Sources tab calls it, and moves focus to the heading when true. */
  takeCitationFocus: () => boolean;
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
 * `scope`: the run on screen. The selected citation belongs to it and reads as none once it changes.
 *
 * The preview's open state and tab. Create it in the page, pass it to AppFrame. Every action is a
 * functional update, so the callbacks are stable and a late call from an old render can't undo a newer one.
 */
export function usePreviewState(initialTab: PreviewTab = "document", scope: string | null = null): PreviewState {
  const [state, setState] = useState<State>({ open: false, tab: initialTab, openedByUser: false });
  // The selected citation belongs to `scope` (the run on screen). When the scope changes the stored
  // selection is cleared, not just hidden, so reopening an earlier run doesn't bring it back.
  const [selection, setSelection] = useState<{ id: string | null; scope: string | null }>({ id: null, scope });
  if (selection.scope !== scope) setSelection({ id: null, scope });
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);
  const selectedCitationId = selection.scope === scope ? selection.id : null;
  const setSelectedCitationId = useCallback((id: string | null) => setSelection({ id, scope: scopeRef.current }), []);
  const opener = useRef<HTMLElement | null>(null);
  const [citationRequest, setCitationRequest] = useState(0);
  const citationFocus = useRef(false);

  const show = useCallback((next?: PreviewTab, { user = false }: ShowOptions = {}) => {
    if (user) opener.current = focusedElement();
    setState((prev) => ({
      open: true,
      // An automatic open keeps the tab the person is reading.
      tab: next === undefined || (!user && prev.open && prev.tab !== next) ? prev.tab : next,
      openedByUser: user || (prev.open && prev.openedByUser),
    }));
  }, []);

  const openCitation = useCallback(
    (id: string) => {
      setSelectedCitationId(id);
      citationFocus.current = true;
      setCitationRequest((n) => n + 1);
      show("sources", { user: true });
    },
    [show, setSelectedCitationId],
  );

  const takeCitationFocus = useCallback(() => {
    const pending = citationFocus.current;
    citationFocus.current = false;
    return pending;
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
    () => ({
      ...state,
      selectedCitationId,
      citationRequest,
      show,
      close,
      toggle,
      setTab,
      selectCitation: setSelectedCitationId,
      openCitation,
      takeCitationFocus,
      takeOpener,
    }),
    [state, selectedCitationId, citationRequest, show, close, toggle, setTab, setSelectedCitationId, openCitation, takeCitationFocus, takeOpener],
  );
}

export const PreviewContext = createContext<PreviewState | null>(null);

/** The preview's controls, for anything inside AppFrame (e.g. a citation that opens its source). */
export function usePreview(): PreviewState {
  const value = useContext(PreviewContext);
  if (!value) throw new Error("usePreview must be used inside AppFrame");
  return value;
}
