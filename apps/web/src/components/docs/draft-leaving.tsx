"use client";

import { MERGE_FIELD, NEEDED, unfinishedIn, type DocJSON, type Unfinished } from "@spector/core/docs";
import type { EditorState } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { Button, Dialog } from "../ui";
import { draftedIn } from "./extensions/drafted";
import type { Spot } from "./rewrite-selection";
import { textIndex, toDocRange } from "./text-index";

/*
 * A word before a document that isn't finished goes to anyone (Slice 8, Task 40): paragraphs Spector wrote that nobody
 * has read, and blanks nobody has filled. Download and Print wait for an answer; Share says it beside the people, who
 * are the firm's own and see the marks too. A finished document goes without a word. The browser's own File > Print
 * can't be held.
 */

export type Leaving = "download" | "print";

const HOW: Record<Leaving, { title: string; anyway: string }> = {
  download: { title: "Download this before it's finished?", anyway: "Download anyway" },
  print: { title: "Print this before it's finished?", anyway: "Print anyway" },
};

/** The most blanks named; the rest are counted. */
const NAMED = 3;
const LIST = new Intl.ListFormat("en-US");
const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What's left in it, as the band over the page says it. */
export function leftWords({ paragraphs, toCheck, blanks }: Unfinished): string {
  const names = [...new Set(blanks.map((b) => b.replace(/[.\s]+$/, "")).filter(Boolean))];
  const more = names.length - NAMED;
  const named = LIST.format([...names.slice(0, NAMED), ...(more > 0 ? [`${more} more`] : [])]);
  return [
    ...(paragraphs ? [`Spector put ${some(paragraphs, "paragraph")} here that nobody has read yet.${toCheck ? ` ${toCheck === 1 ? "One has" : `${toCheck} have`} something to check.` : ""}`] : []),
    ...(blanks.length ? [`${some(blanks.length, "blank")} ${blanks.length === 1 ? "is" : "are"} still to fill${named ? `: ${named}` : ""}.`] : []),
  ].join(" ");
}

const leftIn = (editor: Editor | null) => (editor && !editor.isDestroyed ? unfinishedIn(editor.getJSON() as DocJSON) : null);

/** Where to start: the first paragraph nobody has read, else the first blank or merge field. One in a footnote is the text's to find. */
export function firstUnfinished({ state }: Editor): Spot | null {
  const [unread] = draftedIn(state);
  if (unread) return { from: unread.pos + 1, to: unread.pos + 1 };
  const blank = firstBlank(state);
  let field: Spot | null = null;
  state.doc.descendants((node, pos) => {
    if (!field && node.type.name === MERGE_FIELD) field = { from: pos, to: pos + node.nodeSize };
    return !field;
  });
  const found = field as Spot | null;
  return blank && found ? (blank.from < found.from ? blank : found) : (blank ?? found);
}

function firstBlank(state: EditorState): Spot | null {
  const index = textIndex(state.doc);
  for (const m of index.text.matchAll(NEEDED)) {
    const spot = toDocRange(index, m.index, m.index + m[0].length);
    // One that's only suggested isn't in what goes out, so it isn't counted either.
    if (spot && !state.doc.nodeAt(spot.from)?.marks.some((mark) => mark.type.name === "insertion")) return spot;
  }
  return null;
}

const startLabel = (left: Unfinished) => (left.paragraphs ? "Read them first" : "Go to the first blank");

export interface DraftLeavingHandle {
  /** Goes on at once when the document is finished, and otherwise once the person says so. */
  before: (how: Leaving, go: () => void) => void;
}

export function DraftLeaving({ ref, editor, onGoTo, onReturn }: { ref: Ref<DraftLeavingHandle>; editor: Editor | null; onGoTo: (spot: Spot) => void; onReturn: (event: Event) => void }) {
  const [asked, setAsked] = useState<{ how: Leaving; left: Unfinished } | null>(null);
  const [open, setOpen] = useState(false);
  const go = useRef<() => void>(undefined);
  /** What to do once the dialog has gone: a page is printed, and the text takes the keyboard, without it in the way. */
  const then = useRef<() => void>(undefined);
  useImperativeHandle(
    ref,
    () => ({
      before: (how, start) => {
        const left = leftIn(editor);
        if (!left) return start();
        go.current = start;
        then.current = undefined;
        setAsked({ how, left });
        setOpen(true);
      },
    }),
    [editor],
  );
  const close = (next?: () => void) => {
    then.current = next;
    setOpen(false);
  };
  const first = asked && editor && !editor.isDestroyed ? firstUnfinished(editor) : null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? undefined : close())}
      title={asked ? HOW[asked.how].title : ""}
      description={asked ? leftWords(asked.left) : undefined}
      width={460}
      // The dialog itself: Enter shouldn't answer a question nobody has read.
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).focus();
      }}
      onCloseAutoFocus={(event) => {
        const next = then.current;
        then.current = undefined;
        onReturn(event);
        next?.();
      }}
      footer={
        asked ? (
          <>
            <Button onClick={() => close(go.current)}>{HOW[asked.how].anyway}</Button>
            {first ? (
              <Button variant="primary" onClick={() => close(() => onGoTo(first))}>
                {startLabel(asked.left)}
              </Button>
            ) : null}
          </>
        ) : null
      }
    />
  );
}

/** The same in the Share dialog, over the people, with the way to the first of them. Nothing for a finished document. */
export function SharingUnfinished({ editor, onGoTo }: { editor: Editor | null; onGoTo: (spot: Spot) => void }) {
  const [left] = useState(() => leftIn(editor));
  if (!left || !editor || editor.isDestroyed) return null;
  const first = firstUnfinished(editor);
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-cta-line bg-cta-soft px-3 py-2.5">
      <p className="min-w-0 flex-1 basis-60 text-sm text-ink-2">{leftWords(left)}</p>
      {first ? (
        <Button size="sm" onClick={() => onGoTo(first)}>
          {startLabel(left)}
        </Button>
      ) : null}
    </div>
  );
}
