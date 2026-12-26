"use client";

import { outlineOf, type DocJSON, type OutlineItem } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { scrollWithin } from "@/lib/scroll-within";
import { clsx } from "clsx";
import { ArrowLeft, ListTree } from "lucide-react";
import { Popover } from "radix-ui";
import { useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { floating, Tip } from "../ui";
import { deskTop } from "./desk";
import { usePersonSetting } from "./person-setting";
import { textIndex } from "./text-index";

/*
 * Google Docs' document outline, at the left of the page: the Title and Heading 1 to 3, indented by
 * level, following the text as headings change. A click or Enter on one jumps there: the heading at
 * the top of the page, the cursor in it. The heading the cursor is under is marked. It folds away to
 * an icon (Hide outline), remembered for the person, not the document. It takes a column beside the
 * page when the desk has room for both; with less, the icon opens it over the page; in a window too
 * narrow for the whole page it's hidden, as the ruler is. The list is one tab stop, the arrows moving
 * along it, reached after the text, as the ruler is. When the headings are numbered, each shows its
 * number.
 */

/** How wide the outline's column is, in pixels. */
export const OUTLINE_WIDTH = 224;

/** Where the outline goes: nowhere, an icon that opens it over the page, or a column beside it. */
export type OutlineRoom = "none" | "icon" | "beside";

interface OutlineEntry extends OutlineItem {
  /** Where the heading's text starts in the document. */
  pos: number;
}

const EMPTY: OutlineEntry[] = [];

function readOutline(editor: Editor): OutlineEntry[] {
  if (editor.isDestroyed) return EMPTY;
  const { doc } = editor.state;
  const { blocks } = textIndex(doc);
  return outlineOf(doc.toJSON() as DocJSON).flatMap((item) => {
    const block = blocks[item.index];
    return block ? [{ ...item, pos: block.pos }] : [];
  });
}

/** The outline, read again a moment after the text stops changing: headings needn't follow every key. */
function outlineStore(editor: Editor) {
  let entries = readOutline(editor);
  return {
    get: () => entries,
    subscribe(onChange: () => void) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const handler = ({ transaction }: { transaction: Transaction }) => {
        if (!transaction.docChanged) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          entries = readOutline(editor);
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

const NO_STORE = { get: () => EMPTY, subscribe: () => () => undefined };

/** The outline, and which entry the cursor is under (null above the first). */
function useOutline(editor: Editor | null): { entries: OutlineEntry[]; current: number | null } {
  const store = useMemo(() => (editor ? outlineStore(editor) : NO_STORE), [editor]);
  const entries = useSyncExternalStore(store.subscribe, store.get, store.get);
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!editor) return () => undefined;
      editor.on("transaction", onChange);
      return () => void editor.off("transaction", onChange);
    },
    [editor],
  );
  const readFrom = () => (editor && !editor.isDestroyed ? editor.state.selection.from : 0);
  const from = useSyncExternalStore(subscribe, readFrom, readFrom);
  const at = entries.findLastIndex((entry) => entry.pos <= from);
  return { entries, current: at < 0 ? null : at };
}

/** Puts the cursor at the start of the heading and scrolls it to the top of the page. */
function jumpTo(editor: Editor, entry: OutlineEntry) {
  if (editor.isDestroyed) return;
  const { state, view } = editor;
  // The heading as the text is now: the outline can be a moment behind it.
  const block = textIndex(state.doc).blocks[entry.index];
  if (!block) return;
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, block.pos)));
  // A document that can't be edited takes the keyboard too, to read and select from there.
  view.dom.focus({ preventScroll: true });
  const heading = view.nodeDOM(block.pos - 1);
  if (!(heading instanceof HTMLElement)) return;
  const desk = heading.closest<HTMLElement>("[data-doc-desk]");
  if (desk) desk.scrollTop += heading.getBoundingClientRect().top - deskTop(desk) - 16;
  else scrollWithin(heading, { block: "start" });
}

export interface DocOutlineProps {
  editor: Editor | null;
  personId: string;
  room: OutlineRoom;
  /** The desk is the page's white (Pageless). */
  pageless: boolean;
}

export function DocOutline({ editor, personId, room, pageless }: DocOutlineProps) {
  const [stored, store] = usePersonSetting("outline", personId);
  const collapsed = stored === "collapsed";
  const { entries, current } = useOutline(editor);
  const headingId = useId();
  const jump = (entry: OutlineEntry) => {
    if (editor) jumpTo(editor, entry);
  };

  if (room === "none") return null;
  if (room === "beside" && !collapsed)
    return (
      <nav
        aria-labelledby={headingId}
        className={clsx(
          "order-first flex shrink-0 flex-col pt-3 pl-3",
          pageless ? "bg-paper" : "bg-desk",
        )}
        style={{ width: OUTLINE_WIDTH }}
      >
        <div className="flex items-center gap-1 pr-3 pb-2">
          <Tip label="Hide outline">
            <button
              type="button"
              aria-label="Hide outline"
              aria-expanded
              onClick={() => store("collapsed")}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-icon transition-colors hover:bg-surface-strong hover:text-ink [&_svg]:size-4"
            >
              <ArrowLeft aria-hidden />
            </button>
          </Tip>
          <h2 id={headingId} className="text-sm font-medium text-ink">
            Outline
          </h2>
        </div>
        <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto pr-3 pb-14">
          <OutlineList entries={entries} current={current} onJump={jump} />
        </div>
      </nav>
    );
  return room === "beside" ? (
    <ShowOutline onPress={() => store("open")} />
  ) : (
    <OutlineOver entries={entries} current={current} onJump={jump} />
  );
}

const ICON =
  "absolute top-3 left-3 z-[var(--z-sticky)] inline-flex size-8 items-center justify-center rounded-md border border-line-strong bg-card text-icon shadow-button transition-colors hover:bg-surface hover:text-ink data-[state=open]:bg-surface data-[state=open]:text-ink [&_svg]:size-4";

/** The folded outline: its icon, at the top left of the desk. */
function ShowOutline({ onPress }: { onPress: () => void }) {
  return (
    <Tip label="Show outline" side="right">
      <button
        type="button"
        aria-label="Show outline"
        aria-expanded={false}
        onClick={onPress}
        className={ICON}
      >
        <ListTree aria-hidden />
      </button>
    </Tip>
  );
}

/** Without room beside the page: the icon opens the outline over it, and a jump closes it. */
function OutlineOver({
  entries,
  current,
  onJump,
}: {
  entries: OutlineEntry[];
  current: number | null;
  onJump: (entry: OutlineEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  // A jump gives the keyboard to the text; closing mustn't take it back to the icon.
  const jumped = useRef(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tip label="Show outline" side="right">
        <Popover.Trigger asChild>
          <button type="button" aria-label="Show outline" className={ICON}>
            <ListTree aria-hidden />
          </button>
        </Popover.Trigger>
      </Tip>
      <Popover.Portal>
        <Popover.Content
          aria-label="Outline"
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className={clsx(floating, "scroll-quiet max-h-[60vh] w-64 overflow-y-auto p-2")}
          onCloseAutoFocus={(event) => {
            if (!jumped.current) return;
            jumped.current = false;
            event.preventDefault();
          }}
        >
          <OutlineList
            entries={entries}
            current={current}
            onJump={(entry) => {
              jumped.current = true;
              setOpen(false);
              onJump(entry);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The headings: one tab stop (the current one's), the arrows, Home and End along it, Enter to jump. */
function OutlineList({
  entries,
  current,
  onJump,
}: {
  entries: OutlineEntry[];
  current: number | null;
  onJump: (entry: OutlineEntry) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  if (!entries.length)
    return (
      <p className="px-2 py-1 text-sm text-muted">
        Headings you add to the document will appear here.
      </p>
    );
  const stop = Math.min(entries.length - 1, focused ?? current ?? 0);
  const move = (to: number) =>
    buttons.current[Math.max(0, Math.min(entries.length - 1, to))]?.focus();
  return (
    <ul
      className="flex flex-col gap-px"
      // Leaving the list, its tab stop goes back to the heading the cursor is under.
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(null);
      }}
      onKeyDown={(event) => {
        const at = buttons.current.indexOf(document.activeElement as HTMLButtonElement);
        if (at < 0) return;
        const to =
          event.key === "ArrowDown"
            ? at + 1
            : event.key === "ArrowUp"
              ? at - 1
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? entries.length - 1
                  : null;
        if (to === null) return;
        event.preventDefault();
        move(to);
      }}
    >
      {entries.map((entry, i) => (
        <li key={`${entry.index}:${entry.label ?? ""}${entry.text}`}>
          <button
            ref={(node) => void (buttons.current[i] = node)}
            type="button"
            tabIndex={i === stop ? 0 : -1}
            aria-current={i === current ? "location" : undefined}
            onFocus={() => setFocused(i)}
            onClick={() => onJump(entry)}
            className={clsx(
              "flex min-h-7 w-full items-center rounded-md py-1 pr-2 text-left text-sm text-ink-2 transition-colors hover:bg-surface-strong hover:text-ink",
              "aria-[current=location]:bg-cta-soft aria-[current=location]:font-medium aria-[current=location]:text-cta-ink",
              entry.level === 0 && "font-medium text-ink",
            )}
            style={{ paddingLeft: 8 + entry.level * 12 }}
          >
            <span className="min-w-0 truncate">
              {entry.label ? `${entry.label} ${entry.text}` : entry.text}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
