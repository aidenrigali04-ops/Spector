"use client";

import { PAGE_GAP_PX, pageInches, type PageSetup } from "@spector/core/docs";
import { useEffect } from "react";

/*
 * File > Print and ⌘P (Slice 7): the pages as they're drawn. Printed on the document's paper with no margin of the
 * browser's own, each page of the paged view is one sheet of paper: its header and footer, its page number, the
 * footnotes at its foot, and the text where the layout put it (extensions/page-layout.ts). The page's gaps are the
 * desk's 12px shorter, so page after page lines up with the paper. Everything else on the screen (the menus, the
 * toolbar, the ruler, the outline, the comment margin, highlights) is left off.
 *
 * Pageless, or in a window too narrow for whole pages, there are no pages to print as drawn: the browser makes its
 * own on the document's paper and margins, and the footnotes follow the text.
 *
 * Suggestions print as if rejected, as the downloads go out: what was suggested in is left out, what was suggested
 * out reads as plain text.
 */

/** The document drawn on pages, and not. */
const PAGED = ':root:has([data-doc-text] [data-paged="true"])';
const FLOWING = ':root:not(:has([data-doc-text] [data-paged="true"]))';

/**
 * The stylesheet for printing this document. Whether it's drawn on pages is read when it prints (the selectors
 * above), so the same sheet is right for both. The pages as drawn are a named page with no margin of the browser's.
 */
export function printCss(setup: PageSetup): string {
  const { width, height } = pageInches(setup);
  const { top, right, bottom, left } = setup.margins;
  const heightPx = Math.round(height * 96 * 100) / 100;
  return `
@page { size: ${width}in ${height}in; margin: ${top}in ${right}in ${bottom}in ${left}in; }
@page spector-pages { size: ${width}in ${height}in; margin: 0; }
html:root, html:root.dark {
  color-scheme: light !important;
  --paper: #ffffff !important; --desk: #ffffff !important; --surface: #f4f6f8 !important;
  --ink: #0a0e18 !important; --ink-2: #4a5363 !important; --muted: #646d7c !important;
  --line: rgb(14 20 34 / 0.065) !important; --line-strong: #d6dae1 !important; --line-ink: rgb(14 20 34 / 0.16) !important;
  --cta: #2457f5 !important; --cta-ink: #1d47d1 !important;
}
html, body { background: #ffffff !important; }
body *:not(:has([data-doc-sheet])):not([data-doc-sheet]):not([data-doc-sheet] *) { display: none !important; }
*:has([data-doc-sheet]) {
  display: block !important; position: static !important; overflow: visible !important;
  width: auto !important; min-width: 0 !important; max-width: none !important;
  height: auto !important; min-height: 0 !important; max-height: none !important;
  margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important;
  box-shadow: none !important; transform: none !important; zoom: 1 !important;
}
[data-doc-sheet] { margin: 0 !important; box-shadow: none !important; zoom: 1 !important; background: transparent !important; min-height: 0 !important; }
[data-doc-text] [data-find], [data-doc-text] [data-spell-current], [data-doc-text] [data-comment] { background: none !important; box-shadow: none !important; }
[data-doc-text] [data-drafted] { box-shadow: none !important; }
[data-doc-text] [data-spell] { text-decoration: none !important; }
[data-doc-text] .ProseMirror-selectednode { outline: none !important; }
[data-doc-text] .selectedCell::after, [data-doc-text] .column-resize-handle, [data-doc-text] .ProseMirror-gapcursor { display: none !important; }
[data-doc-text] ins[data-suggestion] { display: none !important; }
[data-doc-text] del[data-suggestion] { text-decoration: none !important; color: inherit !important; }

${FLOWING} [data-doc-sheet] { width: auto !important; max-width: none !important; padding: 0 !important; }
${FLOWING} [data-doc-sheet] > [data-doc-text] { max-width: none !important; margin: 0 !important; }

${PAGED} [data-doc-sheet] {
  page: spector-pages;
  width: var(--page-w) !important; max-width: none !important;
  padding: var(--page-mt) var(--page-mr) var(--page-mb) var(--page-ml) !important;
}
${PAGED} [data-doc-sheet] > [data-page] {
  display: block !important; box-shadow: none !important; background: transparent !important;
  top: var(--print-top) !important; height: ${Math.max(0, heightPx - 1)}px !important;
}
${PAGED} [data-doc-sheet] [data-page-header], ${PAGED} [data-doc-sheet] [data-page-footer] { display: block !important; }
${PAGED} [data-doc-sheet] [data-page-notes] { display: block !important; top: var(--print-top) !important; }
${PAGED} [data-doc-sheet] [data-footnote-list] { display: none !important; }
${PAGED} [data-doc-text] div[data-page-gap] { display: block !important; margin-bottom: -${PAGE_GAP_PX}px !important; }
${PAGED} [data-doc-text] tr[data-page-gap], ${PAGED} [data-doc-text] tr[data-page-clone] { display: table-row !important; }
${PAGED} [data-doc-text] tr[data-page-gap] > td { height: max(0px, calc(var(--page-gap-h, ${PAGE_GAP_PX}px) - ${PAGE_GAP_PX}px)) !important; }
${PAGED} [data-doc-text] [data-page-break] { break-after: auto !important; }
`;
}

/**
 * The document's print stylesheet, for File > Print, ⌘P and the browser's own menu alike. ⌘P (Ctrl+P) from
 * anywhere on the page prints the document; in the text the editor's own keys get there first.
 */
export function DocPrint({ setup, onPrint }: { setup: PageSetup; onPrint: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "p")
        return;
      e.preventDefault();
      onPrint();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPrint]);
  return (
    <style media="print" data-doc-print="">
      {printCss(setup)}
    </style>
  );
}
