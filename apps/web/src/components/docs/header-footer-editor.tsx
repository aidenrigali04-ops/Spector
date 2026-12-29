"use client";

import {
  HEADER_EDGE_PX,
  PAGE_GAP_PX,
  headerFooterRoom,
  type HeaderFooterAttr,
  type HeaderFooterKind,
  type PageBox,
  type PageTextFrame,
} from "@spector/core/docs";
import { TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { clsx } from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { Button, Checkbox } from "../ui";
import { runFromHeaderKeys, type DocUi } from "./commands";
import { HEADER_FOOTER_TEXT, pageNumberStyle } from "./doc-page";
import { setDocAttribute } from "./extensions/document";
import {
  FROM_DOCUMENT,
  HEADER_FOOTER_NAMES,
  headersOf,
  receiveHeaderFooter,
  sendHeaderFooter,
} from "./extensions/header-footer";
import { headerExtensions } from "./extensions/header-schema";
import { detectPlatform } from "./platform";

/*
 * A header or footer being edited (header-footer.tsx): an editor of its own over its page's header,
 * the same size and type as it's drawn, so opening it moves nothing. What's typed goes to the
 * document at once, where it saves and undoes; what changes the document's header from elsewhere comes
 * back here. The arrow keys stay in it: it's another editor from the text's. One longer than a page has
 * room for scrolls in the most its page can give it. In the half inch between
 * it and the page's edge is Google Docs' bar: which one this is, Different first page, and Remove.
 */

/** A header or footer opened to edit: where the click was, or null for the end of its text. */
export interface HeaderRequest {
  /** Each opening is a new one: it takes the keyboard. */
  id: number;
  at: { left: number; top: number } | null;
}

export interface HeaderFooterEditorProps {
  /** The text's editor, whose document the header is in. */
  main: Editor;
  ui: DocUi;
  request: HeaderRequest;
  kind: HeaderFooterKind;
  /** The page it's edited on, from 0. */
  page: number;
  box: PageBox;
  /** Where that page's text is. */
  frame: PageTextFrame;
  /** Which of the document's headers and footers that page draws. */
  attr: HeaderFooterAttr;
  /** It's longer than its page has room for, so its end isn't drawn. */
  cut: boolean;
  onReady: (editor: Editor | null) => void;
  /** Back to the text. */
  onLeave: () => void;
}

/** The position nearest a point, which may be beside the header's text or under it. */
function positionAt(view: EditorView, at: { left: number; top: number }): number | null {
  const box = view.dom.getBoundingClientRect();
  const within = (n: number, from: number, to: number) => Math.min(Math.max(n, from + 1), to - 1);
  const found = view.posAtCoords({
    left: within(at.left, box.left, box.right),
    top: within(at.top, box.top, box.bottom),
  });
  return found?.pos ?? null;
}

export default function HeaderFooterEditor({
  main,
  ui,
  request,
  kind,
  page,
  box,
  frame,
  attr,
  cut,
  onReady,
  onLeave,
}: HeaderFooterEditorProps) {
  const label = `${HEADER_FOOTER_NAMES[attr]}, page ${page + 1}`;
  const labelNow = useRef(label);
  const zone = useRef<HTMLDivElement>(null);
  const sending = useRef(false);

  const [extensions] = useState(() =>
    headerExtensions({
      platform: detectPlatform(),
      run: (id) => runFromHeaderKeys(id, main, ui),
      refused: () => ui.clipboardRefused("paste_plain", "keys"),
    }),
  );
  const [editorProps] = useState(() => ({
    attributes: () => ({
      "aria-label": labelNow.current,
      "aria-multiline": "true",
      class: clsx(HEADER_FOOTER_TEXT, "focus-visible:outline-none"),
    }),
  }));
  const header = useEditor({
    extensions,
    immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    editorProps,
    onUpdate: ({ editor, transaction }) => {
      if (transaction.getMeta(FROM_DOCUMENT)) return;
      sending.current = true;
      sendHeaderFooter(main, editor, attr, transaction.getMeta("composition"));
      sending.current = false;
    },
  });

  // Loaded late, its first editor may be gone before it's on the page (Tiptap destroys one that isn't
  // mounted within a tick) and another made: nothing below acts on one that's gone.
  useEffect(() => {
    if (header.isDestroyed) return;
    onReady(header);
    return () => onReady(null);
  }, [header, onReady]);

  // The document's header comes in as it opens, and whenever it changes there but for what's typed here.
  useEffect(() => {
    if (header.isDestroyed) return;
    let known: unknown;
    const read = () => {
      const value: unknown = main.state.doc.attrs[attr];
      if (value === known) return;
      known = value;
      if (!sending.current) receiveHeaderFooter(header, value);
    };
    read();
    main.on("transaction", read);
    return () => void main.off("transaction", read);
  }, [main, header, attr]);

  useEffect(() => {
    labelNow.current = label;
    if (!header.isDestroyed) header.view.updateState(header.state);
  }, [header, label]);

  // Opened, or another page's clicked: it takes the keyboard, the caret where the click was. In the
  // next frame, once it's on the page for good (React's development mode puts it there twice).
  const { id, at } = request;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (header.isDestroyed) return;
      const { view } = header;
      const { doc, tr } = view.state;
      const pos = (at && positionAt(view, at)) ?? doc.content.size;
      view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(pos), -1)));
      view.focus();
      scrollWithin(zone.current, { block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
    // Once for each opening: what's read of it is as it was then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [header, id]);

  // Whether the caret is in a link: an address becomes one as it's typed, and here is where it's undone.
  const [onLink, setOnLink] = useState(false);
  useEffect(() => {
    if (header.isDestroyed) return;
    const read = () => setOnLink(header.isActive("link"));
    read();
    header.on("transaction", read);
    return () => void header.off("transaction", read);
  }, [header]);

  /** Back to typing, after a control of the bar was pressed with the pointer; by key, the keyboard stays on it. */
  const pressed = useRef(false);
  const backToTyping = () => {
    if (!pressed.current) return;
    pressed.current = false;
    requestAnimationFrame(() => {
      if (!header.isDestroyed) header.view.focus();
    });
  };

  const { differentFirstPage } = headersOf(main.state.doc.attrs);
  const checkbox = useId();
  const atTop = kind === "header";
  return (
    <div
      data-header-editor=""
      role="group"
      aria-label={HEADER_FOOTER_NAMES[attr]}
      className="pointer-events-none absolute inset-x-0 z-10 print:hidden"
      style={{ top: page * (box.heightPx + PAGE_GAP_PX), height: box.heightPx }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onLeave();
      }}
    >
      <div
        ref={zone}
        className={clsx(
          "absolute inset-x-0 border-line",
          atTop ? "top-0 border-b" : "bottom-0 border-t",
        )}
        style={{
          height: atTop ? frame.top : frame.bottom,
          paddingLeft: box.margins.left,
          paddingRight: box.margins.right,
          ...pageNumberStyle(page),
        }}
      >
        <div
          className="pointer-events-auto absolute scroll-quiet overflow-x-hidden overflow-y-auto"
          style={{
            left: box.margins.left,
            right: box.margins.right,
            [atTop ? "top" : "bottom"]: HEADER_EDGE_PX,
            maxHeight: headerFooterRoom(box, frame, kind),
          }}
        >
          <EditorContent editor={header} data-header-text="" />
        </div>
        <div
          className={clsx(
            "pointer-events-auto absolute inset-x-0 flex items-center gap-4 text-xs text-muted",
            atTop ? "top-0" : "bottom-0",
          )}
          style={{
            height: HEADER_EDGE_PX,
            paddingLeft: box.margins.left,
            paddingRight: box.margins.right,
          }}
          onPointerDownCapture={() => (pressed.current = true)}
          onKeyDownCapture={() => (pressed.current = false)}
        >
          <span className="shrink-0 font-medium text-ink-2">{HEADER_FOOTER_NAMES[attr]}</span>
          <span role="status" className="min-w-0 truncate">
            {cut ? `Too long for the page: the end of this ${kind} isn’t shown.` : null}
          </span>
          {onLink ? (
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto shrink-0"
              onClick={() => {
                header.chain().extendMarkRange("link").unsetLink().run();
                pressed.current = true;
                backToTyping();
              }}
            >
              Remove link
            </Button>
          ) : null}
          <span className={clsx("flex shrink-0 items-center gap-1.5", !onLink && "ml-auto")}>
            <Checkbox
              id={checkbox}
              checked={differentFirstPage}
              onCheckedChange={(on) => {
                setDocAttribute(main, "differentFirstPage", on === true);
                backToTyping();
              }}
            />
            <label htmlFor={checkbox} className="select-none">
              Different first page
            </label>
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="-mr-2 shrink-0"
            onClick={() => {
              if (main.state.doc.attrs[attr] !== null) setDocAttribute(main, attr, null);
              onLeave();
            }}
          >
            {atTop ? "Remove header" : "Remove footer"}
          </Button>
        </div>
      </div>
    </div>
  );
}
