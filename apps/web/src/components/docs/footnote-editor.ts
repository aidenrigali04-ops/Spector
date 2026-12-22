"use client";

import { Editor } from "@tiptap/core";
import { Fragment, Slice, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { ReplaceAroundStep, ReplaceStep, type Step } from "@tiptap/pm/transform";
import { scrollWithin } from "@/lib/scroll-within";
import { runFromHeaderKeys, type DocUi } from "./commands";
import { FROM_NOTE, footnoteAt, isFootnote, markSteps } from "./extensions/footnote";
import { NOTE_INDENT_PX, NOTE_TEXT } from "./extensions/note-lines";
import { noteExtensions } from "./extensions/note-schema";
import { detectPlatform } from "./platform";
import { isSuggesting } from "./extensions/suggestions";

/*
 * A footnote edited in place (Task 17): one editor of its own over the note where it's drawn (footnotes.tsx), at
 * the foot of its page or in the list after the text. Its changes are put into the footnote node of the text's
 * document as they're typed, so the document has one history: they save, undo and redo with the text. What changes
 * the note from elsewhere (an undo) comes back here.
 *
 * It's made and given the keyboard at once, in the same task as the key or click that opens it: anything slower and
 * what's typed next lands in the text. It's placed over the drawn note once there is one (a note just put in is
 * drawn after the next layout), and until then it's there, unseen, taking the keys.
 *
 * Escape goes back to just after the reference; so does a click on the note's number. A click in the text closes it.
 */

/** On a note editor's transaction that brings the document's note in: not to send back. */
const FROM_DOCUMENT = "spector:note-from-document";

interface Open {
  main: Editor;
  pos: number;
  number: number;
  editor: Editor;
  box: HTMLElement;
  back: HTMLButtonElement;
  sending: boolean;
  /** Placed over its drawn note at least once. */
  placed: boolean;
  stop: () => void;
}

/** The changes from `a` to `b`: where they start, and where they end in each. Null for none. */
function diff(a: Fragment, b: Fragment): { start: number; endA: number; endB: number } | null {
  const start = a.findDiffStart(b);
  if (start === null) return null;
  let { a: endA, b: endB } = a.findDiffEnd(b) ?? { a: a.size, b: b.size };
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  return { start, endA, endB };
}

/** Whether a change (an undo) touches only the note whose reference is at `pos`, inside it. */
export function changesOnlyNote(tr: Transaction, pos: number): boolean {
  const node = tr.before.nodeAt(pos);
  if (!node || !isFootnote(node) || !tr.steps.length) return false;
  let from = pos + 1;
  let to = pos + node.nodeSize - 1;
  return tr.steps.every((step: Step) => {
    // Text and marks only: a document setting's or a node mark's step maps no positions, but it isn't the note's.
    if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep) && !markSteps(step).length)
      return false;
    if (markSteps(step).some((mark) => mark.from < from || mark.to > to)) return false;
    let inside = true;
    step.getMap().forEach((a, b) => {
      if (a < from || b > to) inside = false;
    });
    from = step.getMap().map(from, -1);
    to = step.getMap().map(to, 1);
    return inside;
  });
}

export class NoteDesk {
  private now: Open | null = null;
  private readonly listeners = new Set<() => void>();
  /** The sheet's zoom: measurements are divided by it. */
  private zoom = 1;
  /** What the note's keys may open around it, and its commands' way to the page. */
  private ui: DocUi | null = null;

  /** The page's controls and the sheet's zoom, as they are now. */
  configure({ ui, zoom }: { ui: DocUi; zoom: number }): void {
    this.ui = ui;
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    // The notes were drawn, and the box placed, before the zoom was known here: placed again at the new one.
    this.place();
  }

  /** Called when a note opens or closes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private changed() {
    for (const listener of this.listeners) listener();
  }

  /** The note being edited: its reference's place in the text, or null. */
  editing(): number | null {
    return this.now?.pos ?? null;
  }

  /** The note's own editor, while one is being edited. */
  editor(): Editor | null {
    const editor = this.now?.editor;
    return editor && !editor.isDestroyed ? editor : null;
  }

  /** Gives the keyboard to the note being edited: false when none is. */
  focus(): boolean {
    const editor = this.editor();
    if (!editor) return false;
    editor.view.focus();
    return true;
  }

  /**
   * Opens the note whose reference is at `pos` to edit, the caret at its end, and gives it the keyboard. In text that
   * can't be edited it shows the note instead. False where there's no note.
   */
  open(main: Editor, pos: number): boolean {
    if (main.isDestroyed) return false;
    const note = footnoteAt(main.state, pos);
    const node = main.state.doc.nodeAt(pos);
    if (!node || !isFootnote(node)) return false;
    // Suggesting: a note shows rather than opens (suggestions in notes are for a later slice).
    if (!main.isEditable || isSuggesting(main.state)) {
      this.show(main, note?.number ?? 1);
      return true;
    }
    if (this.now?.main === main && this.now.pos === pos) return this.focus();
    this.close();
    const sheet = main.view.dom.closest<HTMLElement>("[data-doc-sheet]");
    if (!sheet) return false;
    const number = note?.number ?? 1;

    const box = document.createElement("div");
    box.dataset.noteEditor = "";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", `Footnote ${number}`);
    box.className = "scroll-quiet absolute z-10 bg-paper print:hidden";
    // Unseen until it's over its note.
    box.style.cssText = `top:0;left:0;opacity:0;pointer-events:none;padding-left:${NOTE_INDENT_PX}px`;
    const back = document.createElement("button");
    back.type = "button";
    back.dataset.noteBack = "";
    back.className = `${NOTE_TEXT} absolute top-0 left-0 cursor-pointer text-left text-[0.75em] leading-none text-cta-ink hover:underline focus-visible:outline-2 focus-visible:outline-cta`;
    back.style.width = `${NOTE_INDENT_PX}px`;
    const holder = document.createElement("div");
    box.append(back, holder);
    sheet.append(box);

    const editor: Editor = new Editor({
      element: holder,
      extensions: noteExtensions({
        platform: detectPlatform(),
        run: (id) => (this.ui ? runFromHeaderKeys(id, main, this.ui) : false),
        refused: () => this.ui?.clipboardRefused("paste_plain", "keys"),
      }),
      content: { type: "doc", content: [{ type: "paragraph", content: node.content.toJSON() }] },
      editorProps: {
        attributes: () => ({
          role: "textbox",
          "aria-label": `Footnote ${this.now?.number ?? number}`,
          "aria-multiline": "true",
          class: `${NOTE_TEXT} focus-visible:outline-none`,
        }),
      },
      onUpdate: ({ transaction }) => {
        if (!transaction.getMeta(FROM_DOCUMENT)) this.send();
      },
    });

    const open: Open = {
      main,
      pos,
      number,
      editor,
      box,
      back,
      sending: false,
      placed: false,
      stop: () => undefined,
    };
    this.now = open;
    this.number(open, number);

    const onMain = ({ transaction }: { transaction: Transaction }) => this.follow(open, transaction);
    const onFocus = () => this.close();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      this.leave();
    };
    const onBack = (event: MouseEvent) => {
      event.preventDefault();
      this.leave(true);
    };
    main.on("transaction", onMain);
    main.on("focus", onFocus);
    box.addEventListener("keydown", onKey);
    back.addEventListener("click", onBack);
    open.stop = () => {
      main.off("transaction", onMain);
      main.off("focus", onFocus);
      box.removeEventListener("keydown", onKey);
      back.removeEventListener("click", onBack);
    };

    // The keyboard now: the caret at the note's end.
    const { view } = editor;
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    view.focus();
    this.place();
    this.changed();
    return true;
  }

  /** Closes the note being edited, if one is. The keyboard stays where it is. */
  close(): void {
    const open = this.now;
    if (!open) return;
    this.now = null;
    open.stop();
    if (!open.editor.isDestroyed) open.editor.destroy();
    open.box.remove();
    this.changed();
  }

  /** Back to the text, just after the note's reference, which is brought into view. */
  leave(scroll = false): void {
    const open = this.now;
    if (!open) return;
    const { main, pos } = open;
    this.close();
    if (main.isDestroyed) return;
    const node = main.state.doc.nodeAt(pos);
    const at = node && isFootnote(node) ? pos + node.nodeSize : null;
    const { state, view } = main;
    if (at !== null) {
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
      // Into view inside the desk only: ProseMirror's own scrolls every scrolling ancestor, the shell's frame too.
      const ref = view.nodeDOM(pos);
      if (scroll && ref instanceof HTMLElement) scrollWithin(ref, { block: "nearest" });
    }
    view.focus();
  }

  /**
   * Over its note where it's drawn: at the foot of its page, or in the list after the text. Called whenever the notes
   * are drawn again. A note that runs on to the next page is edited in the room of its first part, and scrolls.
   */
  place(): void {
    const open = this.now;
    if (!open || open.editor.isDestroyed) return;
    const sheet = open.box.parentElement;
    if (!sheet) return;
    const n = open.number;
    const target =
      sheet.querySelector<HTMLElement>(`[data-page-notes] [data-note-part="${n}"][data-note-from="0"]`) ??
      sheet.querySelector<HTMLElement>(`[data-footnote-list="shown"] [data-listed-note="${n}"]`);
    if (!target) return;
    const zoom = this.zoom > 0 ? this.zoom : 1;
    const from = sheet.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const runsOn = Boolean(
      sheet.querySelector(`[data-page-notes] [data-note-part="${n}"]:not([data-note-from="0"])`),
    );
    const { style } = open.box;
    style.top = `${(to.top - from.top) / zoom}px`;
    style.left = `${(to.left - from.left) / zoom}px`;
    style.width = `${to.width / zoom}px`;
    style.minHeight = `${to.height / zoom}px`;
    style.maxHeight = runsOn ? `${to.height / zoom}px` : "";
    style.overflowY = runsOn ? "auto" : "";
    style.opacity = "";
    style.pointerEvents = "";
    if (!open.placed) {
      open.placed = true;
      scrollWithin(open.box, { block: "nearest" });
    }
  }

  /** Its number, on the button back to the reference and in its name. */
  private number(open: Open, number: number) {
    open.number = number;
    open.back.textContent = String(number);
    open.back.setAttribute("aria-label", `Back to footnote ${number} in the text`);
    open.box.setAttribute("aria-label", `Footnote ${number}`);
    if (!open.editor.isDestroyed) open.editor.view.updateState(open.editor.view.state);
  }

  /** The text's document changed: where the reference is now, and the note as it is there now. */
  private follow(open: Open, tr: Transaction) {
    if (this.now !== open || !tr.docChanged) return;
    const mapped = tr.mapping.mapResult(open.pos, 1);
    const node = mapped.deletedAfter ? null : open.main.state.doc.nodeAt(mapped.pos);
    if (!node || !isFootnote(node)) {
      this.close();
      return;
    }
    open.pos = mapped.pos;
    const number = footnoteAt(open.main.state, open.pos)?.number ?? open.number;
    if (number !== open.number) this.number(open, number);
    if (!open.sending) this.receive(open, node);
  }

  /** The document's note, into the editor: only what differs, the caret kept. */
  private receive(open: Open, node: ProseMirrorNode) {
    const { editor } = open;
    if (editor.isDestroyed) return;
    const next = Fragment.fromJSON(editor.schema, node.content.toJSON());
    const now = editor.state.doc.firstChild?.content ?? Fragment.empty;
    const change = diff(now, next);
    if (!change) return;
    const tr = editor.state.tr.replace(
      1 + change.start,
      1 + change.endA,
      new Slice(next.cut(change.start, change.endB), 0, 0),
    );
    editor.view.dispatch(tr.setMeta(FROM_DOCUMENT, true).setMeta("addToHistory", false));
  }

  /** What's typed, into the document's note: only what differs, as one step. */
  private send() {
    const open = this.now;
    if (!open || open.main.isDestroyed || open.editor.isDestroyed) return;
    const { main, pos } = open;
    // A document that went read-only while the note was open takes nothing from it.
    if (!main.isEditable) return;
    const node = main.state.doc.nodeAt(pos);
    if (!node || !isFootnote(node)) return;
    const typed = open.editor.state.doc.firstChild?.content ?? Fragment.empty;
    const next = Fragment.fromJSON(main.schema, typed.toJSON());
    const change = diff(node.content, next);
    if (!change) return;
    const tr = main.state.tr
      .replace(
        pos + 1 + change.start,
        pos + 1 + change.endA,
        new Slice(next.cut(change.start, change.endB), 0, 0),
      )
      .setMeta(FROM_NOTE, true)
      .setMeta("preventAutolink", true);
    open.sending = true;
    try {
      main.view.dispatch(tr);
    } finally {
      open.sending = false;
    }
  }

  /** A note in text that can't be edited: brought into view where it's drawn. */
  private show(main: Editor, number: number) {
    const sheet = main.view.dom.closest<HTMLElement>("[data-doc-sheet]");
    const drawn =
      sheet?.querySelector<HTMLElement>(`[data-page-notes] [data-note-part="${number}"][data-note-from="0"]`) ??
      sheet?.querySelector<HTMLElement>(`[data-footnote-list="shown"] [data-listed-note="${number}"]`);
    if (drawn) scrollWithin(drawn, { block: "center" });
  }

  /** Closes what's open for good, as the page goes. */
  destroy(): void {
    this.close();
    this.listeners.clear();
  }
}
