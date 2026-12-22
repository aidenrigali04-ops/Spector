"use client";

import {
  NOTE_SPACE,
  NOTES_HEAD,
  PAGE_GAP_PX,
  type PageBox,
  type PageFrame,
} from "@spector/core/docs";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { clsx } from "clsx";
import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { footnoteAt, footnotesOf } from "./extensions/footnote";
import { drawNote, knownNoteLines, NOTE_INDENT_PX, NOTE_TEXT } from "./extensions/note-lines";
import { pageLayoutKey, type NoteMark } from "./extensions/page-layout";

/*
 * Footnotes as they're read (Task 17): at the foot of the page each one's reference is on, under a short rule and
 * above the footer, in the lines the page layout put there (extensions/page-layout.ts). A note that runs on is
 * drawn as two parts, the rest of it first at the next page's foot. Pageless, or on a desk too narrow for whole
 * pages, the notes are listed once after the text, as Google Docs does.
 *
 * What's drawn is read from the editor as each page's parts (a note, its number, which of its lines), never as
 * places in the text: typing moves every place after it, and nothing is drawn again for that. A page's notes are
 * drawn again only when a note on it changes, comes, goes or moves to another page. Notes are found by their number
 * when they're clicked. The notes are measured off the page in the type and width they're drawn in here
 * (note-lines.ts), so nothing moves between the layout and what's drawn.
 *
 * The parts at each page's foot are pictures of the notes, hidden from screen readers: a note's words would be read
 * twice where it runs on. The list after the text is what's read, on pages as in Pageless, and what's printed.
 */

/** A note as it's drawn: its number and its text. */
interface DrawnNote {
  number: number;
  node: ProseMirrorNode;
}

/** A part of a note at a page's foot: lines `from` up to `to` of its text, `top` down it and `height` tall. */
interface DrawnPart extends DrawnNote {
  from: number;
  to: number;
  top: number;
  height: number;
}

/** A page's notes: the parts, and how tall they are together with the rule above them. */
interface PageOfNotes {
  parts: readonly DrawnPart[];
  height: number;
}

/** What's drawn: each page's notes (null for a page with none), and every note, in order. */
interface NotesNow {
  pages: readonly (PageOfNotes | null)[];
  notes: readonly DrawnNote[];
}

const NOTHING: NotesNow = { pages: [], notes: [] };

/** A page's notes from its marks: null while one isn't measured yet, or for a page with none. */
function pageOf(state: EditorState, marks: readonly NoteMark[] | undefined): PageOfNotes | null {
  if (!marks?.length) return null;
  const parts: DrawnPart[] = [];
  let height = 0;
  for (const mark of marks) {
    const note = footnoteAt(state, mark.pos);
    const lines = note && knownNoteLines(note.node);
    if (!note || !lines?.length) return null;
    const to = Math.min(mark.to, lines.length);
    if (to <= mark.from) continue;
    const top = mark.from > 0 ? lines[mark.from - 1]! : 0;
    const part = { number: note.number, node: note.node, from: mark.from, to, top };
    parts.push({ ...part, height: lines[to - 1]! - top });
    height += (parts.length > 1 ? NOTE_SPACE : NOTES_HEAD) + lines[to - 1]! - top;
  }
  return parts.length ? { parts, height } : null;
}

const sameNote = (a: DrawnNote, b: DrawnNote) => a.node === b.node && a.number === b.number;

const samePart = (a: DrawnPart, b: DrawnPart) =>
  sameNote(a, b) && a.from === b.from && a.to === b.to && a.top === b.top && a.height === b.height;

const samePage = (a: PageOfNotes | null, b: PageOfNotes | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.height === b.height &&
    a.parts.length === b.parts.length &&
    a.parts.every((p, i) => samePart(p, b.parts[i]!)));

/** The same list as `was` where nothing in it changed, each unchanged item the old one: `was` itself if none did. */
function kept<T>(was: readonly T[], next: T[], same: (a: T, b: T) => boolean): readonly T[] {
  let changed = was.length !== next.length;
  for (let i = 0; i < next.length; i++) {
    const old = was[i];
    if (old !== undefined && same(old, next[i]!)) next[i] = old;
    else changed = true;
  }
  return changed ? next : was;
}

/** What's drawn now: the same object until a note, its number, its lines or its page change. */
function useNotes(editor: Editor | null): NotesNow {
  const last = useRef<NotesNow>(NOTHING);
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!editor) return () => undefined;
      const onTransaction = ({ transaction }: { transaction: Transaction }) => {
        if (transaction.docChanged || transaction.getMeta(pageLayoutKey)) changed();
      };
      editor.on("transaction", onTransaction);
      editor.on("pagesDone", changed);
      return () => {
        editor.off("transaction", onTransaction);
        editor.off("pagesDone", changed);
      };
    },
    [editor],
  );
  const read = () => {
    if (!editor || editor.isDestroyed) return NOTHING;
    const { state } = editor;
    const all = footnotesOf(state);
    const was = last.current;
    if (all.length === 0) return was.notes.length === 0 ? was : (last.current = NOTHING);
    const notes = kept(
      was.notes,
      all.map(({ number, node }) => ({ number, node })),
      sameNote,
    );
    const marks = pageLayoutKey.getState(state)?.pages ?? [];
    const pages = kept(
      was.pages,
      marks.map((page) => pageOf(state, page.notes)),
      samePage,
    );
    if (notes === was.notes && pages === was.pages) return was;
    return (last.current = { pages, notes });
  };
  return useSyncExternalStore(subscribe, read, () => NOTHING);
}

/** Opens a note to edit, or goes back to its reference, by the note's number. */
export type NoteAction = (number: number) => void;

/** What the notes do when they're clicked, and what's told when they've been drawn. */
export interface NoteActions {
  /** A click in a note's text: it opens to edit. */
  onOpen?: NoteAction;
  /** A click on a note's number: back to its reference. */
  onBack?: NoteAction;
  /** The notes were drawn again: the note being edited goes over its drawn note. */
  onDrawn?: () => void;
}

/**
 * The notes at the foot of each page, on the sheets. `box` and `frame` are the pages' measures; `onOpen`, where the
 * text can be edited, opens a note that's clicked.
 */
export function PageFootnotes({
  editor,
  box,
  frame,
  onOpen,
  onBack,
  onDrawn,
}: {
  editor: Editor | null;
  box: PageBox;
  frame: PageFrame;
} & NoteActions) {
  const now = useDeferredValue(useNotes(editor));
  useLayoutEffect(() => onDrawn?.());
  const step = box.heightPx + PAGE_GAP_PX;
  return now.pages.map((page, i) => {
    if (!page) return null;
    const text = i === 0 ? frame.first : frame.rest;
    const bottom = i * step + text.top + text.textHeight;
    return (
      <PageNotes
        key={i}
        index={i}
        top={bottom - page.height}
        left={box.margins.left}
        width={box.textWidthPx}
        page={page}
        onOpen={onOpen}
        onBack={onBack}
      />
    );
  });
}

/** One page's notes: the rule, then each part, the foot of the last on the foot of the page's text. */
const PageNotes = memo(function PageNotes({
  index,
  top,
  left,
  width,
  page,
  onOpen,
  onBack,
}: {
  index: number;
  top: number;
  left: number;
  width: number;
  page: PageOfNotes;
  onOpen?: NoteAction;
  onBack?: NoteAction;
}) {
  return (
    <div
      aria-hidden
      data-page-notes={index}
      className="absolute print:hidden"
      // Printed, the pages follow each other with no desk between them (doc-print.tsx).
      style={{ top, left, width, ["--print-top" as string]: `${top - index * PAGE_GAP_PX}px` }}
    >
      <div className="relative" style={{ height: NOTES_HEAD }}>
        <div className="absolute top-2 left-0 h-px w-36 bg-line-strong" />
      </div>
      {page.parts.map((part, k) => (
        <div
          key={`${part.number} ${part.from}`}
          data-note-part={part.number}
          data-note-from={part.from}
          className={clsx("relative overflow-y-clip", onOpen && "cursor-text")}
          style={{ height: part.height, marginTop: k ? NOTE_SPACE : 0 }}
          onMouseDown={onOpen ? pressed(() => onOpen(part.number)) : undefined}
        >
          {part.from === 0 ? <NoteNumber number={part.number} onBack={onBack} /> : null}
          <div
            className="absolute inset-x-0"
            style={{ top: -part.top, paddingLeft: NOTE_INDENT_PX }}
          >
            <NoteText node={part.node} />
          </div>
        </div>
      ))}
    </div>
  );
});

/** A main-button press, the page's own handling of it kept from the text. */
const pressed = (act: () => void) => (event: React.MouseEvent) => {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  act();
};

/**
 * A note's number in the gutter beside its first line, where any number takes the same room. A click on it goes back
 * to its reference.
 */
function NoteNumber({ number, onBack }: { number: number; onBack?: NoteAction }) {
  return (
    <span
      data-note-number=""
      className={clsx(
        NOTE_TEXT,
        "absolute top-0 left-0 text-[0.75em] leading-none",
        onBack && "cursor-pointer hover:text-cta-ink",
      )}
      style={{ width: NOTE_INDENT_PX }}
      onMouseDown={onBack ? pressed(() => onBack(number)) : undefined}
    >
      <sup>{number}</sup>
    </span>
  );
}

/** A note's text, drawn as it's measured (drawNote), so its lines break where the layout counted them. */
const NoteText = memo(function NoteText({ node }: { node: ProseMirrorNode }) {
  const draw = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) el.replaceChildren(drawNote(node));
    },
    [node],
  );
  return <div ref={draw} className={NOTE_TEXT} />;
});

/**
 * Every note once, after the text: what Pageless and a narrow window show, and what a screen reader reads on
 * pages (`shown` false), where the parts at each page's foot are pictures.
 */
export function FootnoteList({
  editor,
  shown,
  onOpen,
  onBack,
  onDrawn,
}: {
  editor: Editor | null;
  shown: boolean;
} & NoteActions) {
  const { notes } = useDeferredValue(useNotes(editor));
  useLayoutEffect(() => {
    if (shown) onDrawn?.();
  });
  if (notes.length === 0) return null;
  return (
    <section
      aria-label="Footnotes"
      role="doc-endnotes"
      data-footnote-list={shown ? "shown" : "read"}
      // Printed, the list is there on pages too: the browser makes its own pages, and the parts at their feet aren't
      // printed (Slice 7 prints the pages as they're drawn).
      className={clsx(
        "print:static print:mx-0 print:mt-8 print:block",
        shown
          ? "mx-auto mt-8 w-full max-w-[var(--pageless-w)]"
          : "sr-only print:not-sr-only",
      )}
    >
      <div aria-hidden className="mb-2 h-px w-36 bg-line-strong" />
      <ol className="m-0 list-none p-0">
        {notes.map((note) => (
          <ListedNote
            key={note.number}
            note={note}
            onOpen={shown ? onOpen : undefined}
            onBack={shown ? onBack : undefined}
          />
        ))}
      </ol>
    </section>
  );
}

const ListedNote = memo(function ListedNote({
  note,
  onOpen,
  onBack,
}: {
  note: DrawnNote;
  onOpen?: NoteAction;
  onBack?: NoteAction;
}) {
  return (
    <li
      role="doc-footnote"
      aria-label={`Footnote ${note.number}`}
      data-listed-note={note.number}
      className={clsx("relative mt-1 first:mt-0", onOpen && "cursor-text")}
      style={{ paddingLeft: NOTE_INDENT_PX }}
      onMouseDown={onOpen ? pressed(() => onOpen(note.number)) : undefined}
    >
      <NoteNumber number={note.number} onBack={onBack} />
      <NoteText node={note.node} />
    </li>
  );
});
