"use client";

import {
  HEADER_FOOTER_ATTRS,
  NO_HEADERS,
  NO_HEIGHTS,
  PAGE_GAP_PX,
  SPECTOR_STYLES,
  headerFooterAttr,
  headerFooterRoom,
  pageFrame,
  pageWorth,
  type HeaderFooterHeights,
  type HeaderFooterKind,
  type HeaderFooterSet,
  type PageBox,
  type PageFrame,
} from "@spector/core/docs";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import dynamic from "next/dynamic";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { scrollWithin } from "@/lib/scroll-within";
import type { DocUi } from "./commands";
import {
  DocSheet,
  HEADER_FOOTER_TEXT,
  HeaderFooterText,
  pageNumberStyle,
  type SheetHeaders,
} from "./doc-page";
import { footnotesOf } from "./extensions/footnote";
import {
  changesOnlyHeaders,
  HEADER_FOOTER_NAMES,
  headerFooterWords,
  headersOf,
} from "./extensions/header-footer";
import { changesOnlyNote, NoteDesk } from "./footnote-editor";
import { FootnoteList, PageFootnotes } from "./footnotes";
import { pageLayoutKey, pageLayoutOf, setPageGeometry } from "./extensions/page-layout";
import { normalVariables, stylesOf } from "./extensions/styles";
import type { HeaderRequest } from "./header-footer-editor";

/*
 * The pages under the text, with their headers and footers (Task 16). A header is drawn on every page
 * it's on, on the sheets behind the text: one set of elements for all the pages, each page's number
 * coming from its sheet, so a document of 300 pages redraws nothing as its text is typed. It's edited
 * in place, as in Google Docs: double-click a page's header or footer, or Insert > Headers & footers,
 * and an editor of its own (header-footer-editor.tsx) takes that page's place for it, the other pages
 * following as it changes. Escape, or a click in the text, goes back to the text.
 *
 * A header or footer taller than its margin pushes the text in on every page it's on: its height is
 * measured here, off the page, and the page layout (extensions/page-layout.ts) given the pages' text
 * heights. One longer than a page can show is drawn and measured as far as a page of it goes
 * (pageWorth) and cut to its room, the document keeping all of it. Pageless, or on a desk too narrow for a whole page, there are no pages and nothing is drawn.
 */

const loadEditor = () => import("./header-footer-editor");
/** The header's editor loads when one is first opened, or in idle time after the text is laid out. */
const HeaderFooterEditor = dynamic(loadEditor, { ssr: false });

/**
 * What the page around the sheets may ask of what's edited on them in place: a header or footer, or a footnote. Only
 * one is open at a time.
 */
export interface HeaderFooterControl {
  /** Opens the header or footer of the caret's page to edit; false where there are no pages. */
  open: (kind: HeaderFooterKind) => boolean;
  /** Opens the footnote whose reference is at `pos` to edit, and gives it the keyboard; false where there's none. */
  openNote: (pos: number) => boolean;
  /** Closes whatever is being edited in place. */
  close: () => void;
  /** The header's, footer's or footnote's own editor, while one is being edited. */
  editor: () => Editor | null;
  /** Gives the keyboard to what's being edited in place; false when nothing is. */
  focus: () => boolean;
  /** Whether a change (an undo) touches only what's being edited in place: the headers, or the open note. */
  nestedOnly: (tr: Transaction) => boolean;
}

interface Editing extends HeaderRequest {
  page: number;
  kind: HeaderFooterKind;
}

const NO_ATTRS: Readonly<Record<string, unknown>> = {};

/** The document's settings now: the same object until one of them changes, whatever is typed. */
function useDocAttrs(editor: Editor | null): Readonly<Record<string, unknown>> {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!editor) return () => undefined;
      const onTransaction = ({ transaction }: { transaction: Transaction }) => {
        if (transaction.docChanged) changed();
      };
      editor.on("transaction", onTransaction);
      return () => void editor.off("transaction", onTransaction);
    },
    [editor],
  );
  return useSyncExternalStore(
    subscribe,
    () => editor?.state.doc.attrs ?? NO_ATTRS,
    () => NO_ATTRS,
  );
}

/**
 * The pages the editor has laid the text out on (extensions/page-layout.ts): until the first are laid
 * out, the text is on one sheet that runs to its end. `once`: it has been laid out to its end before.
 */
function usePageLayout(editor: Editor | null) {
  const [layout, setLayout] = useState({ pages: 1, done: false, once: false });
  useEffect(() => {
    if (!editor) return;
    const read = () => {
      // Pageless or a narrow desk has no layout: the last one stands, and nothing redraws for it.
      if (!pageLayoutKey.getState(editor.state)?.geometry) return;
      const { pages, done } = pageLayoutOf(editor.state);
      setLayout((was) =>
        was.pages === pages && was.done === done ? was : { pages, done, once: was.once || done },
      );
    };
    // Only the layout's own transactions change the pages, and it may be done without one.
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.getMeta(pageLayoutKey)) read();
    };
    editor.on("transaction", onTransaction);
    editor.on("pagesDone", read);
    read();
    return () => {
      editor.off("transaction", onTransaction);
      editor.off("pagesDone", read);
    };
  }, [editor]);
  return layout;
}

/** The page the caret is on, from 0. */
function caretPage(editor: Editor): number {
  const pages = pageLayoutKey.getState(editor.state)?.pages ?? [];
  const { head } = editor.state.selection;
  let page = 0;
  while (page + 1 < pages.length && pages[page + 1]!.pos <= head) page += 1;
  return page;
}

/** The page, and its header or footer, at a point `y` down the sheet (at 100%): null in the text or on the desk. */
export function headerFooterAt(
  y: number,
  { box, frame, pages }: { box: PageBox; frame: PageFrame; pages: number },
): { page: number; kind: HeaderFooterKind } | null {
  const step = box.heightPx + PAGE_GAP_PX;
  const page = Math.floor(y / step);
  if (page < 0 || page >= pages) return null;
  const at = y - page * step;
  const { top, bottom } = page === 0 ? frame.first : frame.rest;
  if (at < top) return { page, kind: "header" };
  if (at > box.heightPx - bottom && at <= box.heightPx) return { page, kind: "footer" };
  return null;
}

/** Whether the text itself is drawn at a point: a table's row or an image too tall for its page runs on over the margin. */
export function overText(target: Element, x: number, y: number): boolean {
  if (target.closest("img, canvas, svg, video")) return true;
  const { ownerDocument } = target;
  // The standard's way, and Safari's.
  const place = ownerDocument.caretPositionFromPoint?.(x, y);
  const range = place ? null : ownerDocument.caretRangeFromPoint?.(x, y);
  const node = place?.offsetNode ?? range?.startContainer;
  const offset = place?.offset ?? range?.startOffset ?? 0;
  if (!node || node.nodeType !== Node.TEXT_NODE || !target.contains(node)) return false;
  // The letters on both sides of the nearest place for a caret: the point is on one of them, or in a margin beside.
  const letters = ownerDocument.createRange();
  letters.setStart(node, Math.max(0, offset - 1));
  letters.setEnd(node, Math.min((node as Text).length, offset + 1));
  return [...letters.getClientRects()].some(
    (box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom,
  );
}

/**
 * The document's headers and footers once each, after its text, for a screen reader: what's drawn on the sheets is
 * behind the text and says nothing.
 */
function HeadersRead({ set }: { set: HeaderFooterSet }) {
  const used = HEADER_FOOTER_ATTRS.flatMap((attr) => {
    const content = set[attr];
    if (!content || (!set.differentFirstPage && attr.startsWith("first"))) return [];
    return [{ attr, words: headerFooterWords(content) }];
  });
  if (!used.length) return null;
  return (
    <section aria-label="Headers and footers" className="sr-only print:hidden">
      {used.map(({ attr, words }) => (
        <div key={attr} role="group" aria-label={HEADER_FOOTER_NAMES[attr]}>
          {words.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      ))}
    </section>
  );
}

export function PagedSheet({
  editor,
  editable,
  paged,
  zoom,
  box,
  pageless,
  ui,
  control,
  onNestedEditor,
  children,
}: {
  editor: Editor | null;
  editable: boolean;
  /** Drawn on real pages: not Pageless, and the desk has room for a whole page. */
  paged: boolean;
  zoom: number;
  box: PageBox;
  pageless: boolean;
  ui: DocUi;
  control: React.Ref<HeaderFooterControl>;
  /** The editor of the header, footer or footnote being edited, and null once none is. */
  onNestedEditor: (editor: Editor | null) => void;
  /** The text. */
  children: React.ReactNode;
}) {
  const layout = usePageLayout(editor);
  const pages = Math.max(1, layout.pages);
  const attrs = useDocAttrs(editor);
  const set = paged ? headersOf(attrs) : (NO_HEADERS as HeaderFooterSet);
  const styles = editor && !editor.isDestroyed ? stylesOf(editor.state.doc) : null;
  const look = styles ? normalVariables(styles) : undefined;
  const { size } = (styles ?? SPECTOR_STYLES).normal;

  // Every page's copy follows the header as it's typed, behind the typing.
  const drawn = useDeferredValue(set);
  const texts = useMemo(
    () =>
      Object.fromEntries(
        HEADER_FOOTER_ATTRS.map((attr) => [
          attr,
          drawn[attr] ? <HeaderFooterText content={pageWorth(drawn[attr], box, size)} /> : null,
        ]),
      ) as Record<(typeof HEADER_FOOTER_ATTRS)[number], React.ReactNode>,
    [drawn, box, size],
  );

  const measure = useRef<HTMLDivElement>(null);
  const heights = useHeights(measure, texts, zoom, look, box);
  const { differentFirstPage } = drawn;
  const frame = useMemo(
    () => pageFrame(box, heights, differentFirstPage),
    [box, heights, differentFirstPage],
  );
  useGeometry(editor, paged ? frame : null, box.textWidthPx, zoom);

  /* Editing one in place. */
  const [editing, setEditing] = useState<Editing | null>(null);
  const canEdit = Boolean(editor) && editable && paged;
  if (editing && !canEdit) setEditing(null);
  const now = canEdit && editing ? { ...editing, page: Math.min(editing.page, pages - 1) } : null;
  // The header being edited, as the keyboard and the menus see it: set as it's opened, before it's drawn.
  const open = useRef(false);
  useLayoutEffect(() => {
    open.current = now !== null;
  });
  const requests = useRef(0);
  const headerEditor = useRef<Editor | null>(null);
  /* A footnote edited in place: made and given the keyboard at once (footnote-editor.ts). */
  const [desk] = useState(() => new NoteDesk());
  useLayoutEffect(() => desk.configure({ ui, zoom }), [desk, ui, zoom]);
  // A document that goes read-only (trashed, access lost, the lease taken by another tab) closes its note.
  useEffect(() => {
    if (!editable) desk.close();
  }, [editable, desk]);
  const edit = useCallback(
    (next: Omit<Editing, "id">) => {
      desk.close();
      open.current = true;
      // Until its editor has loaded, what's typed goes nowhere, and never into the text.
      if (editor && !editor.isDestroyed && editor.view.hasFocus()) editor.view.dom.blur();
      setEditing({ ...next, id: ++requests.current });
    },
    [desk, editor],
  );
  const close = useCallback(() => {
    open.current = false;
    setEditing(null);
  }, []);
  /** Escape: back to the text of the page that was being edited, where the caret is or by the header. */
  const leave = () => {
    if (!editor || editor.isDestroyed || !now) return close();
    const { state, view } = editor;
    if (caretPage(editor) !== now.page) {
      const marks = pageLayoutKey.getState(state)?.pages ?? [];
      const end = (marks[now.page + 1]?.pos ?? state.doc.content.size + 1) - 1;
      const near =
        now.kind === "header"
          ? TextSelection.near(state.doc.resolve(marks[now.page]?.pos ?? 0))
          : TextSelection.near(state.doc.resolve(Math.max(0, end)), -1);
      view.dispatch(state.tr.setSelection(near));
    }
    close();
    view.focus();
  };
  const onReady = useCallback(
    (next: Editor | null) => {
      headerEditor.current = next;
      // A header closed by a click that opened a note: the toolbar works on the note.
      onNestedEditor(next ?? desk.editor());
    },
    [onNestedEditor, desk],
  );
  const openNote = useCallback(
    (pos: number) => {
      if (!editor || editor.isDestroyed) return false;
      if (open.current) close();
      return desk.open(editor, pos);
    },
    [editor, desk, close],
  );
  /** Where the note with this number has its reference: null for none. */
  const noteNumbered = useCallback(
    (number: number) => {
      if (!editor || editor.isDestroyed) return null;
      return footnotesOf(editor.state).find((note) => note.number === number)?.pos ?? null;
    },
    [editor],
  );
  /** A click in a drawn note: it opens to edit. */
  const openNumbered = useCallback(
    (number: number) => {
      const pos = noteNumbered(number);
      if (pos !== null) openNote(pos);
    },
    [noteNumbered, openNote],
  );
  /** A note's number: back to just after its reference, brought into view. */
  const backToReference = useCallback(
    (number: number) => {
      const pos = noteNumbered(number);
      if (!editor || editor.isDestroyed || pos === null) return;
      desk.close();
      const node = editor.state.doc.nodeAt(pos);
      if (!node) return;
      const { state, view } = editor;
      const at = Math.min(pos + node.nodeSize, state.doc.content.size);
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
      // Into view inside the desk only: ProseMirror's own scrolls every scrolling ancestor, the shell's frame too.
      const ref = view.nodeDOM(pos);
      if (ref instanceof HTMLElement) scrollWithin(ref, { block: "nearest" });
      view.focus();
    },
    [editor, desk, noteNumbered],
  );
  const placeNote = useCallback(() => desk.place(), [desk]);
  // The note's editor to the toolbar and the menus as it opens and closes; a reference clicked opens its note.
  useEffect(() => {
    const told = desk.subscribe(() => {
      if (!open.current) onNestedEditor(desk.editor());
    });
    if (!editor) return told;
    const onOpen = ({ pos }: { pos: number }) => void openNote(pos);
    editor.on("footnoteOpen", onOpen);
    return () => {
      told();
      editor.off("footnoteOpen", onOpen);
      desk.close();
    };
  }, [editor, desk, openNote, onNestedEditor]);
  useEffect(() => () => desk.destroy(), [desk]);
  useImperativeHandle(
    control,
    () => ({
      open: (kind) => {
        if (!editor || editor.isDestroyed || !canEdit) return false;
        edit({ page: caretPage(editor), kind, at: null });
        return true;
      },
      openNote,
      close: () => {
        desk.close();
        close();
      },
      editor: () => (open.current ? headerEditor.current : desk.editor()),
      focus: () => {
        if (!open.current) return desk.focus();
        // Not drawn yet, it takes the keyboard as it opens.
        headerEditor.current?.view.focus();
        return true;
      },
      nestedOnly: (tr) => {
        if (open.current) return changesOnlyHeaders(tr);
        const note = desk.editing();
        return note !== null && changesOnlyNote(tr, note);
      },
    }),
    [editor, canEdit, edit, close, openNote, desk],
  );

  // The text taking the keyboard, however it did, is back to the text.
  useEffect(() => {
    if (!editor) return;
    editor.on("focus", close);
    return () => void editor.off("focus", close);
  }, [editor, close]);

  // So the first double-click opens it at once.
  const { once } = layout;
  useEffect(() => {
    if (!once || !canEdit || typeof requestIdleCallback !== "function") return;
    const id = requestIdleCallback(() => void loadEditor().catch(() => undefined));
    return () => cancelIdleCallback(id);
  }, [once, canEdit]);

  /**
   * A double-click on a page's header or footer opens it; while one is being edited, a click is
   * enough, and a click anywhere else on the pages goes back to the text.
   */
  const onMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element;
    // Not from a menu or picker of the text's, whose events come through here too.
    if (!canEdit || event.button !== 0 || !event.currentTarget.contains(target)) return;
    if (target.closest("[data-header-editor]")) return;
    const sheet = event.currentTarget.getBoundingClientRect();
    const hit = headerFooterAt((event.clientY - sheet.top) / zoom, { box, frame, pages });
    if (hit && (now || event.detail > 1) && !overText(target, event.clientX, event.clientY)) {
      event.preventDefault();
      event.stopPropagation();
      edit({ ...hit, at: { left: event.clientX, top: event.clientY } });
    } else if (now) close();
  };

  const nowAttr = now ? headerFooterAttr(now.kind, now.page, set.differentFirstPage) : "header";
  const nowFrame = now?.page === 0 ? frame.first : frame.rest;
  const hasHeaders = HEADER_FOOTER_ATTRS.some((attr) => texts[attr]);
  const headers: SheetHeaders | null =
    hasHeaders || now
      ? {
          first: {
            header: texts[headerFooterAttr("header", 0, differentFirstPage)],
            footer: texts[headerFooterAttr("footer", 0, differentFirstPage)],
          },
          rest: { header: texts.header, footer: texts.footer },
          editing: now,
          lastFooter: layout.once,
        }
      : null;

  return (
    <DocSheet
      zoom={zoom}
      box={box}
      pageless={pageless}
      pages={pages}
      laidOut={layout.done}
      frame={frame}
      headers={headers}
      style={look as React.CSSProperties | undefined}
      onMouseDownCapture={onMouseDown}
    >
      {children}
      {paged ? (
        <PageFootnotes
          editor={editor}
          box={box}
          frame={frame}
          onOpen={editable ? openNumbered : undefined}
          onBack={backToReference}
          onDrawn={placeNote}
        />
      ) : null}
      <FootnoteList
        editor={editor}
        shown={!paged}
        onOpen={editable ? openNumbered : undefined}
        onBack={backToReference}
        onDrawn={placeNote}
      />
      {now ? null : <HeadersRead set={drawn} />}
      {now && editor ? (
        <HeaderFooterEditor
          main={editor}
          ui={ui}
          request={now}
          kind={now.kind}
          page={now.page}
          box={box}
          frame={nowFrame}
          attr={nowAttr}
          cut={heights[nowAttr] > headerFooterRoom(box, nowFrame, now.kind)}
          onReady={onReady}
          onLeave={leave}
        />
      ) : null}
      {/* Each header and footer as tall as it's drawn, off the page, to be measured. */}
      {hasHeaders ? (
        <div
          ref={measure}
          aria-hidden
          className="pointer-events-none invisible absolute top-0 -z-10 h-0 overflow-hidden"
          style={{ left: box.margins.left, width: box.textWidthPx, ...pageNumberStyle(pages - 1) }}
        >
          {HEADER_FOOTER_ATTRS.map((attr) =>
            texts[attr] ? (
              <div key={attr} data-measure={attr} className={HEADER_FOOTER_TEXT}>
                {texts[attr]}
              </div>
            ) : null,
          )}
        </div>
      ) : null}
    </DocSheet>
  );
}

/** How tall each header and footer is at 100%, before the page is drawn, and again when a font comes. */
function useHeights(
  measure: React.RefObject<HTMLDivElement | null>,
  ...drawn: [texts: unknown, zoom: number, look: unknown, box: PageBox]
): HeaderFooterHeights {
  const [heights, setHeights] = useState<HeaderFooterHeights>(NO_HEIGHTS);
  const [texts, zoom, look, box] = drawn;
  useLayoutEffect(() => {
    const el = measure.current;
    const read = () => {
      const next: HeaderFooterHeights = { ...NO_HEIGHTS };
      for (const attr of HEADER_FOOTER_ATTRS) {
        const part = el?.querySelector(`[data-measure="${attr}"]`);
        // Whole pixels, so a zoom that rounds a line otherwise doesn't lay the document out again.
        if (part) next[attr] = Math.ceil(part.getBoundingClientRect().height / zoom - 0.1);
      }
      setHeights((was) =>
        HEADER_FOOTER_ATTRS.every((attr) => was[attr] === next[attr]) ? was : next,
      );
    };
    read();
    if (!el || typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(read);
    for (const part of el.children) observer.observe(part);
    return () => observer.disconnect();
  }, [measure, texts, zoom, look, box]);
  return heights;
}

/** Gives the page layout the pages' measures, or none. */
function useGeometry(
  editor: Editor | null,
  frame: PageFrame | null,
  textWidth: number,
  scale: number,
): void {
  const laidOutOnce = useRef(false);
  useEffect(() => {
    if (!editor) return;
    const geometry = frame
      ? {
          textHeight: frame.rest.textHeight,
          gap: frame.gap,
          first: { textHeight: frame.first.textHeight, gap: frame.firstGap },
          textWidth,
          scale,
        }
      : null;
    if (laidOutOnce.current) {
      setPageGeometry(editor, geometry);
      return;
    }
    // The first time, once the browser has drawn page 1: it lays the text out after that anyway, and
    // page 1 isn't kept waiting for the change.
    const run = () => {
      laidOutOnce.current = true;
      setPageGeometry(editor, geometry);
    };
    if (typeof requestIdleCallback !== "function") {
      const id = setTimeout(run, 50);
      return () => clearTimeout(id);
    }
    const id = requestIdleCallback(run, { timeout: 300 });
    return () => cancelIdleCallback(id);
  }, [editor, frame, textWidth, scale]);
}
