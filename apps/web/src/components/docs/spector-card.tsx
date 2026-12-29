"use client";

import type { Editor } from "@tiptap/core";
import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { SpectorMark, WorkingMark } from "../brand/logos";
import { IconButton } from "../ui";
import type { Spot } from "./rewrite-selection";

/*
 * What Spector's cards by the text share (Slice 8): the frame they're drawn in, beside the words they're about, and
 * where the small button that opens one floats.
 */

/** The floating button's size, and how far it stays from the text. */
export const FLOATING = 32;
export const GAP = 6;

export interface ScreenBox {
  left: number;
  top: number;
  bottom: number;
  /** Where the last line of it ends. */
  end: number;
}

/** Where these places are on the screen: the top of the first line, the bottom of the last, and where that ends. */
export function boxOf(editor: Editor, spots: readonly Spot[]): ScreenBox | null {
  const [first, last] = [spots[0], spots.at(-1)];
  if (!first || !last || editor.isDestroyed) return null;
  try {
    const from = editor.view.coordsAtPos(first.from, 1);
    const to = editor.view.coordsAtPos(last.to, -1);
    return { left: Math.min(from.left, to.left), top: from.top, bottom: to.bottom, end: to.right };
  } catch {
    // Not laid out now.
    return null;
  }
}

type Find = (editor: Editor, desk: DOMRect | null) => { left: number; top: number } | null;

/**
 * Where a button floats by the text, as the caret, the page and the window move: where `find` says, and nowhere while
 * the mouse is down or the keyboard is elsewhere. `find` is the same function every time, or this starts over.
 */
export function useFloatingSpot(editor: Editor, find: Find): { at: { left: number; top: number } | null; root: RefObject<HTMLButtonElement | null> } {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const root = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let frame = 0;
    let pressed = false;
    const place = () => {
      if (editor.isDestroyed) return;
      const here = editor.isFocused || root.current === document.activeElement;
      const found = !pressed && here ? find(editor, editor.view.dom.closest("[data-doc-desk]")?.getBoundingClientRect() ?? null) : null;
      if (!found) return setAt(null);
      const [left, top] = [Math.round(found.left), Math.round(found.top)];
      setAt((was) => (was && was.left === left && was.top === top ? was : { left, top }));
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const down = (e: Event) => {
      if (root.current?.contains(e.target as Node)) return;
      pressed = true;
      later();
    };
    const up = () => {
      pressed = false;
      later();
    };
    later();
    editor.on("selectionUpdate", later);
    editor.on("update", later);
    editor.on("focus", later);
    editor.on("blur", later);
    window.addEventListener("scroll", later, true);
    window.addEventListener("resize", later);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("selectionUpdate", later);
      editor.off("update", later);
      editor.off("focus", later);
      editor.off("blur", later);
      window.removeEventListener("scroll", later, true);
      window.removeEventListener("resize", later);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [editor, find]);
  return { at, root };
}

const CARD_WIDTH = 440;
const EDGE = 12;
/** Less room than this under the text, and more above it: the card goes above. */
const ROOM = 300;

export function SpectorCard({
  title,
  stage,
  working,
  closeLabel,
  aside,
  anchor,
  focus,
  onClose,
  children,
  footer,
}: {
  title: string;
  /** What it's showing: a button that goes with a change of it leaves the keyboard on the card. */
  stage: string;
  working: boolean;
  /** What closing it does: "Discard" when that loses something. */
  closeLabel: string;
  /** Beside the title. */
  aside?: ReactNode;
  /** Where the text it's about is. */
  anchor: () => ScreenBox | null;
  /** What has the keyboard as it opens; the card itself when there's nothing to type in. */
  focus?: RefObject<HTMLElement | null>;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  const [place, setPlace] = useState<CSSProperties>({ visibility: "hidden" });
  const find = useRef(anchor);
  // It opens by the text and stays there, so the document can be read around it.
  useLayoutEffect(() => {
    const put = () => {
      const at = find.current();
      const { innerWidth: w, innerHeight: h } = window;
      const width = Math.min(CARD_WIDTH, w - 2 * EDGE);
      const left = Math.max(EDGE, Math.min(at?.left ?? (w - width) / 2, w - width - EDGE));
      const under = Math.max(EDGE, Math.min((at?.bottom ?? h / 3) + 8, h - EDGE));
      const over = Math.max(0, Math.min(at?.top ?? 0, h) - 8);
      if (h - under < ROOM && over > h - under) setPlace({ left, width, bottom: h - over, maxHeight: over - EDGE });
      else setPlace({ left, width, top: Math.min(under, h - ROOM), maxHeight: h - Math.min(under, h - ROOM) - EDGE });
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, []);
  // After the menu it was picked from has let the keyboard go.
  useEffect(() => {
    const frame = requestAnimationFrame(() => (focus?.current ?? box.current)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [stage]);

  return (
    <div
      ref={box}
      role="dialog"
      aria-labelledby={heading}
      tabIndex={-1}
      data-spector-card=""
      style={place}
      onKeyDown={(e) => {
        // A list open over the card closes first, by itself.
        if (e.key !== "Escape" || e.nativeEvent.isComposing || !box.current?.contains(e.target as Node)) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      className="fixed z-[var(--z-float)] flex flex-col rounded-lg border border-line-strong bg-card text-sm text-ink shadow-modal outline-none"
    >
      <header className="flex items-center gap-2 py-2 pr-2 pl-4">
        {working ? <WorkingMark size={16} /> : <SpectorMark size={16} />}
        <h2 id={heading} className="min-w-0 flex-1 truncate font-semibold">
          {title}
        </h2>
        {aside}
        <IconButton label={closeLabel} shortcut="Esc" size="sm" onClick={onClose}>
          <X aria-hidden />
        </IconButton>
      </header>
      <div className="scroll-quiet min-h-0 overflow-y-auto px-4 pb-3" aria-live="polite" aria-busy={working}>
        {children}
      </div>
      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">{footer}</footer>
    </div>
  );
}
