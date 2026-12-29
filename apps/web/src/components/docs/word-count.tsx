"use client";

import { countWords, keysFor, type WordCount } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button, Checkbox, Dialog, Tip } from "../ui";
import { textOf as textOutsideNotes } from "./extensions/footnote";
import { pageLayoutOf } from "./extensions/page-layout";
import { detectPlatform } from "./platform";

/*
 * Tools > Word count (⌘⇧C), as Google Docs': pages, words, characters and characters excluding
 * spaces, for the document and, when something is selected, for the selection ("12 of 1,234"). Pages
 * are the page setup's pages; Pageless has none, so they're left out. "Display word count while
 * typing" keeps a small count at the bottom left of the page, which opens the dialog; it's remembered
 * for the person.
 */

/**
 * The text that's counted: a line break between blocks and for a hard break, a chip's label in place. Not the
 * footnotes, which Google Docs doesn't count either.
 */
export function textOf(doc: ProseMirrorNode, from: number, to: number): string {
  return textOutsideNotes(doc, from, to, "\n", (leaf) => {
    if (leaf.type.name === "hardBreak") return "\n";
    const label: unknown = leaf.attrs.label;
    return typeof label === "string" ? label : "";
  });
}

export interface DocCounts {
  document: WordCount;
  /** Null when nothing is selected. */
  selection: WordCount | null;
}

function countsOf(editor: Editor): DocCounts {
  const { doc, selection } = editor.state;
  return {
    document: countWords(textOf(doc, 0, doc.content.size)),
    selection: selection.empty ? null : countWords(textOf(doc, selection.from, selection.to)),
  };
}

/** The counts, read again at most every 150 ms while the text or the selection changes. */
function countStore(editor: Editor) {
  let counts = countsOf(editor);
  return {
    get: () => counts,
    subscribe(onChange: () => void) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const handler = ({ transaction }: { transaction: Transaction }) => {
        if (timer || (!transaction.docChanged && !transaction.selectionSet)) return;
        timer = setTimeout(() => {
          timer = undefined;
          if (editor.isDestroyed) return;
          counts = countsOf(editor);
          onChange();
        }, 150);
      };
      editor.on("transaction", handler);
      return () => {
        clearTimeout(timer);
        editor.off("transaction", handler);
      };
    },
  };
}

const number = (n: number) => n.toLocaleString("en-US");
/** "12 of 1,234" with a selection, else "1,234". */
const ofDocument = (selected: number | undefined, all: number) =>
  selected === undefined ? number(all) : `${number(selected)} of ${number(all)}`;

/** The count at the bottom left while typing: "1,234 words", or "12 of 1,234 words" with a selection. */
export function WordCountChip({ editor, onOpen }: { editor: Editor; onOpen: () => void }) {
  const [platform] = useState(detectPlatform);
  const store = useMemo(() => countStore(editor), [editor]);
  const { document, selection } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const words = ofDocument(selection?.words, document.words);
  const noun = document.words === 1 ? "word" : "words";
  return (
    <Tip label="Word count" shortcut={keysFor("word_count", platform) ?? undefined} side="top">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className="absolute bottom-3 left-3 z-[var(--z-sticky)] h-7 rounded-md bg-card px-2.5 text-xs text-ink-2 tabular-nums shadow-float transition-colors hover:bg-surface hover:text-ink"
      >
        {words} {noun}
      </button>
    </Tip>
  );
}

export interface WordCountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editor: Editor | null;
  /** Drawn on pages: Pageless has none to count. */
  paged: boolean;
  showWhileTyping: boolean;
  onShowWhileTyping: (show: boolean) => void;
  /** Where the keyboard goes once it's closed: back to the text. */
  onCloseAutoFocus?: (event: Event) => void;
}

export function WordCountDialog({
  open,
  onOpenChange,
  editor,
  paged,
  showWhileTyping,
  onShowWhileTyping,
  onCloseAutoFocus,
}: WordCountDialogProps) {
  const ok = useRef<HTMLButtonElement>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Word count"
      width={400}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        ok.current?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <Button ref={ok} variant="primary" onClick={() => onOpenChange(false)}>
          OK
        </Button>
      }
    >
      {open && editor ? <Counts editor={editor} paged={paged} /> : null}
      <label className="mt-5 flex items-center gap-2.5 text-sm text-ink">
        <Checkbox
          checked={showWhileTyping}
          onCheckedChange={(on) => onShowWhileTyping(on === true)}
        />
        Display word count while typing
      </label>
    </Dialog>
  );
}

/** How many pages there are, once they're all laid out: a long document's last are done in idle time. */
function usePageCount(editor: Editor): number | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      editor.on("transaction", onChange);
      editor.on("pagesDone", onChange);
      return () => {
        editor.off("transaction", onChange);
        editor.off("pagesDone", onChange);
      };
    },
    [editor],
  );
  const read = () => {
    if (editor.isDestroyed) return null;
    const { pages, done } = pageLayoutOf(editor.state);
    return done ? pages : null;
  };
  return useSyncExternalStore(subscribe, read, read);
}

/** The counts as they were when the dialog opened, the pages once they're counted. */
function Counts({ editor, paged }: { editor: Editor; paged: boolean }) {
  const [{ document, selection }] = useState(() => countsOf(editor));
  const pages = usePageCount(editor);
  const rows: [string, string][] = [
    ...(paged ? [["Pages", pages ? number(pages) : "Counting…"] as [string, string]] : []),
    ["Words", ofDocument(selection?.words, document.words)],
    ["Characters", ofDocument(selection?.characters, document.characters)],
    [
      "Characters excluding spaces",
      ofDocument(selection?.charactersNoSpaces, document.charactersNoSpaces),
    ],
  ];
  return (
    <dl className="flex flex-col text-sm">
      {rows.map(([term, value]) => (
        <div
          key={term}
          className="flex items-baseline justify-between gap-6 border-b border-line py-2 first:pt-0"
        >
          <dt className="text-ink-2">{term}</dt>
          <dd className="text-ink tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
