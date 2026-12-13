"use client";

import { addToClientContextAction } from "@/app/(paper)/(app)/matters/[id]/actions";
import { Button, Kbd, MENU_SURFACE } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ADD_TO_CONTEXT_COPY,
  ADD_TO_CONTEXT_SHORTCUT,
  ADDED_AS_NOTE_COPY,
  ADDED_TO_CONTEXT_COPY,
  FACT_FAILED_COPY,
} from "@/lib/fact-sheet-copy";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

/** The matter a selection is added to: the open chat's, or the check's it is filed to. */
export interface ClientContextMatter {
  id: string;
  name: string;
}

/** Where selected text came from, as the fact sheet keeps it. */
export interface SelectionSource {
  kind: "case" | "check" | "chat";
  /** The opinion's link, or the check's or chat's page. */
  ref: string;
  title: string;
}

/** What a SelectionPopover's extra buttons are given: the selected text, and a way to close the surface. */
export interface SelectionActionsProps {
  text: string;
  close: () => void;
}

const MatterContext = createContext<ClientContextMatter | null>(null);

/** Makes "Add to client context" available to every SelectionPopover below, for this matter. */
export function ClientContextProvider({
  matter,
  children,
}: {
  matter: ClientContextMatter | null;
  children: ReactNode;
}) {
  return <MatterContext.Provider value={matter}>{children}</MatterContext.Provider>;
}

type Phase =
  | { phase: "open" }
  | { phase: "adding" }
  | { phase: "added"; note: boolean }
  | { phase: "failed"; error: string };
interface Picked {
  text: string;
  top: number;
  left: number;
}

const MARK = "data-selection-popover";
/** The surface's name when it offers more than "Add to client context". */
const SELECTION_ACTIONS_LABEL = "Selected text";
const isShortcut = (e: KeyboardEvent) =>
  e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyA";
const WIDTH = 260;

/**
 * Text selected inside `children` (with the mouse, or Shift and the arrow keys) shows a small surface with
 * "Add to client context": the button, or Alt+Shift+A while the text is selected, adds the text word for
 * word to the matter's fact sheet with `source`; Escape closes it. The innermost popover around a selection
 * answers. With no matter open (no ClientContextProvider, or one with null) it renders `children` alone and
 * offers nothing (decided 2026-12-07: nothing to add to, so nothing shown), unless `actions` gives it more to
 * offer: those buttons sit in the same surface, after "Add to client context" when there is a matter, and the
 * surface becomes a toolbar (a chat answer's "Add to client" and Copy).
 */
export function SelectionPopover({
  source,
  actions,
  children,
}: {
  source: SelectionSource;
  /** More buttons for the selected text; `close` closes the surface. */
  actions?: ComponentType<SelectionActionsProps>;
  children: ReactNode;
}) {
  const matter = useContext(MatterContext);
  if (!matter && !actions) return <>{children}</>;
  return (
    <Selectable matter={matter} source={source} actions={actions}>
      {children}
    </Selectable>
  );
}

function Selectable({
  matter,
  source,
  actions,
  children,
}: {
  matter: ClientContextMatter | null;
  source: SelectionSource;
  actions?: ComponentType<SelectionActionsProps>;
  children: ReactNode;
}) {
  const Actions = actions;
  const root = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [phase, setPhase] = useState<Phase>({ phase: "open" });
  const [announcement, setAnnouncement] = useState("");
  /** While adding or showing the outcome, a collapsed selection doesn't close the surface. */
  const held = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The text the surface is showing for, if any. */
  const shown = useRef<string | null>(null);
  const hide = useCallback(() => {
    shown.current = null;
    setPicked(null);
  }, []);

  const close = useCallback(() => {
    held.current = false;
    if (timer.current) clearTimeout(timer.current);
    hide();
    setPhase({ phase: "open" });
  }, [hide]);

  useEffect(() => {
    function onSelection() {
      if (held.current) return;
      const s = document.getSelection();
      if (!s || s.rangeCount === 0 || s.isCollapsed) return hide();
      const range = s.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
      if (!el || el.closest(`[${MARK}]`) !== root.current) return hide();
      const text = s.toString();
      if (!text.trim()) return hide();
      const rect =
        typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null;
      // The same selection again (a repeated event) keeps what the surface shows, such as an error.
      if (shown.current === text) return;
      shown.current = text;
      setPhase({ phase: "open" });
      setPicked({ text, top: (rect?.bottom ?? 0) + 8, left: rect?.left ?? 0 });
    }
    document.addEventListener("selectionchange", onSelection);
    return () => document.removeEventListener("selectionchange", onSelection);
  }, [hide]);

  const add = useCallback(async () => {
    if (!picked || !matter || held.current) return;
    held.current = true;
    setPhase({ phase: "adding" });
    let result: Awaited<ReturnType<typeof addToClientContextAction>>;
    try {
      result = await addToClientContextAction(matter.id, { text: picked.text, source });
    } catch {
      result = { ok: false, error: FACT_FAILED_COPY };
    }
    if (result.ok) {
      const note = result.note === true;
      setPhase({ phase: "added", note });
      setAnnouncement(`${note ? ADDED_AS_NOTE_COPY : ADDED_TO_CONTEXT_COPY}: ${matter.name}`);
      timer.current = setTimeout(close, 2500);
    } else {
      held.current = false;
      setPhase({ phase: "failed", error: result.error });
    }
  }, [picked, matter, source, close]);

  useEffect(() => {
    if (!picked) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (isShortcut(e)) {
        e.preventDefault();
        void add();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [picked, add, close]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const left = picked
    ? Math.max(
        16,
        Math.min(picked.left, (typeof window === "undefined" ? 0 : window.innerWidth) - WIDTH - 16),
      )
    : 0;

  return (
    <div ref={root} className="contents" {...{ [MARK]: "" }}>
      {children}
      {picked
        ? createPortal(
            <div
              role={actions ? "toolbar" : "group"}
              aria-label={actions ? SELECTION_ACTIONS_LABEL : ADD_TO_CONTEXT_COPY}
              // Pressing the button must not clear the selection it adds.
              onMouseDown={(e) => e.preventDefault()}
              className={cn(MENU_SURFACE, "fixed z-50 flex flex-col items-start gap-1")}
              style={{ top: picked.top, left }}
            >
              {!matter ? null : phase.phase === "added" ? (
                <p className="max-w-[240px] px-1 text-xs text-muted">
                  {phase.note ? ADDED_AS_NOTE_COPY : ADDED_TO_CONTEXT_COPY}
                </p>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={phase.phase === "adding"}
                  aria-keyshortcuts={ADD_TO_CONTEXT_SHORTCUT}
                  onClick={() => void add()}
                >
                  {ADD_TO_CONTEXT_COPY}
                  <Kbd>{ADD_TO_CONTEXT_SHORTCUT}</Kbd>
                </Button>
              )}
              {Actions ? <Actions text={picked.text} close={close} /> : null}
              {phase.phase === "failed" ? (
                <p role="alert" className="max-w-[240px] px-1 text-xs text-danger">
                  {phase.error}
                </p>
              ) : null}
            </div>,
            document.body,
          )
        : null}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
