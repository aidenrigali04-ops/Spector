"use client";

import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { useEffect } from "react";
import { WHOLE_PAGE_WIDTH } from "./doc-page";
import { PAGE_BREAK_INSERTED } from "./extensions/page-break";

/*
 * A page break on the paged view pushes what follows to the next page, as in Google Docs: the text
 * flows on one long page with a dashed line where each page's text ends (doc-page.tsx), so each
 * break is sized to the rest of its page, in document order, whenever the text's height, the page
 * or the zoom changes. In Pageless, or a desk too narrow to draw the whole page, a break is its
 * dashed rule (the styles in doc-body.tsx). After a break goes in, the caret's new page is scrolled
 * into the desk.
 */

const BREAK = "[data-page-break]";

export function usePageBreakFill({
  sheet,
  editor,
  pageless,
  pageHeight,
  scale,
}: {
  /** The page: its text is the editor's. */
  sheet: React.RefObject<HTMLElement | null>;
  editor: Editor | null;
  pageless: boolean;
  /** How tall a page's text is, in pixels at 100%. */
  pageHeight: number;
  /** The zoom the page is drawn at. */
  scale: number;
}): void {
  useEffect(() => {
    const text = sheet.current?.querySelector<HTMLElement>("[data-doc-text] > .ProseMirror");
    const desk = text?.closest<HTMLElement>("[data-doc-desk]");
    if (!text || !desk || !editor || editor.isDestroyed) return;
    let frame = 0;
    let follow = false;

    const layout = () => {
      frame = 0;
      const breaks = text.querySelectorAll<HTMLElement>(BREAK);
      const fill = !pageless && desk.clientWidth >= WHOLE_PAGE_WIDTH && pageHeight > 0;
      const top = text.getBoundingClientRect().top;
      for (const node of breaks) {
        if (!fill) {
          delete node.dataset.fill;
          node.style.height = "";
          continue;
        }
        node.dataset.fill = "";
        // Where the break starts on its page, at 100%: everything before it is laid out already.
        const at = (node.getBoundingClientRect().top - top) / scale;
        const into = ((at % pageHeight) + pageHeight) % pageHeight;
        const height = `${Math.round((pageHeight - into) * 100) / 100}px`;
        if (node.style.height !== height) node.style.height = height;
      }
      if (follow) {
        follow = false;
        showCaret(editor, desk);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(layout);
    };
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.getMeta(PAGE_BREAK_INSERTED)) follow = true;
      if (transaction.docChanged) schedule();
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(text);
    observer.observe(desk);
    editor.on("transaction", onTransaction);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      editor.off("transaction", onTransaction);
    };
  }, [sheet, editor, pageless, pageHeight, scale]);
}

/** Scrolls the desk, and nothing else, so the caret is in view. */
function showCaret(editor: Editor, desk: HTMLElement) {
  if (editor.isDestroyed) return;
  const caret = editor.view.coordsAtPos(editor.state.selection.head);
  const box = desk.getBoundingClientRect();
  const room = 48;
  if (caret.bottom > box.bottom - room) desk.scrollTop += caret.bottom - box.bottom + room;
  else if (caret.top < box.top + room) desk.scrollTop -= box.top + room - caret.top;
}
