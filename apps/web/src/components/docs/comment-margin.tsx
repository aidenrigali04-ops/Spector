"use client";

import { stackCards, type CardSpot } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { Segmented, Sheet } from "../ui";
import { CommentCard, Composer } from "./comment-card";
import type { CommentSpector, UnsentReply } from "./comment-spector";
import type { DocComments, ThreadView } from "./comments-data";
import { commentDraft, commentRanges, type CommentRange } from "./extensions/comments";
import type { Suggestion } from "./extensions/suggestions";
import { SuggestionCard } from "./suggestion-card";

/*
 * Where a document's comments are read and written. Beside the page when the desk has room (CommentMargin), as
 * Google Docs does: each open thread's card level with its text, pushed down so none overlaps, the active one
 * exactly level with its text and the ones above it pushed up; the card for a new comment too. With less room,
 * and always for the comment list (Open comment history), a panel from the right (CommentPanel): the open
 * threads in the order of their text, or the resolved ones, each with the text it's on. Both are reached after
 * the text, as the outline and the ruler are. Suggestions (Suggesting mode) have cards among the threads', in the
 * order of their text, with Accept and Reject for whoever is editing.
 */

/** The margin's width: a card and the desk either side of it, in pixels. */
export const COMMENT_COLUMN = 280;
const CARD_WIDTH = 256;
const DRAFT = "draft";

/** A suggestion's card's id among the threads': theirs are uuids, so the two never meet. */
export const suggestionCardId = (s: Suggestion) => `s:${s.key}`;

/** The ranges and the draft, read again as the text changes. */
function useRanges(editor: Editor | null) {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!editor) return () => undefined;
      editor.on("transaction", onChange);
      return () => void editor.off("transaction", onChange);
    },
    [editor],
  );
  const read = () => (editor && !editor.isDestroyed ? commentRanges(editor.state) : EMPTY_RANGES);
  const readDraft = () => (editor && !editor.isDestroyed ? commentDraft(editor.state) : null);
  return {
    ranges: useSyncExternalStore(subscribe, read, read),
    draft: useSyncExternalStore(subscribe, readDraft, readDraft),
  };
}

const EMPTY_RANGES: ReadonlyMap<string, CommentRange | null> = new Map();

/** The open threads in the order of their text, those whose text is gone last. */
export function inTextOrder(
  threads: readonly ThreadView[],
  ranges: ReadonlyMap<string, CommentRange | null>,
): ThreadView[] {
  const at = (t: ThreadView) => ranges.get(t.id)?.from ?? Number.POSITIVE_INFINITY;
  return threads
    .filter((t) => !t.resolvedAt)
    .sort((a, b) => at(a) - at(b) || a.createdAt.localeCompare(b.createdAt));
}

/** Which of the threads the panel lists. */
export type CommentList = "open" | "resolved";

export interface CommentSurfaceProps {
  editor: Editor | null;
  comments: DocComments;
  active: string | null;
  onActivate: (id: string) => void;
  /** Writing a new comment: what it'll say goes here. */
  drafting: boolean;
  /** The new comment's text, and whom it's assigned to (one it mentions). */
  onDraftSubmit: (body: string, assignee?: string) => Promise<string | boolean>;
  onDraftCancel: () => void;
  viewerId: string;
  timeZone: string;
  canComment: boolean;
  /** Back to the text, with the keyboard. */
  onReturn: () => void;
  /** The document's suggestions, in the order of their text. */
  suggestions: readonly Suggestion[];
  /** Whether this person can accept or reject suggestions now. */
  canReview: boolean;
  onAccept: (s: Suggestion) => void;
  onReject: (s: Suggestion) => void;
  /** Spector in the threads; null where that's off. */
  spector: CommentSpector | null;
  /** The replies typed and not posted, by thread. */
  unsent: Readonly<Record<string, UnsentReply>>;
  onUnsent: (thread: string, next: UnsentReply) => void;
}

/** The comments beside the page. */
export function CommentMargin({
  editor,
  comments,
  active,
  onActivate,
  drafting,
  onDraftSubmit,
  onDraftCancel,
  viewerId,
  timeZone,
  canComment,
  onReturn,
  suggestions,
  canReview,
  onAccept,
  onReject,
  spector,
  unsent,
  onUnsent,
  zoom,
}: CommentSurfaceProps & { zoom: number }) {
  const column = useRef<HTMLDivElement>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const { ranges, draft } = useRanges(editor);
  const [layout, setLayout] = useState<{ tops: ReadonlyMap<string, number>; bottom: number }>({
    tops: new Map(),
    bottom: 0,
  });
  const { tops } = layout;
  const [tick, setTick] = useState(0);

  // The cards on text, in the text's order: a thread whose text is gone has no place beside it.
  const items = useMemo(() => {
    const list: { id: string; from: number; thread: ThreadView | null; suggestion?: Suggestion }[] = [];
    for (const thread of inTextOrder(comments.threads, ranges)) {
      const range = ranges.get(thread.id);
      if (range) list.push({ id: thread.id, from: range.from, thread });
    }
    for (const suggestion of suggestions)
      list.push({ id: suggestionCardId(suggestion), from: suggestion.from, thread: null, suggestion });
    if (drafting && draft) list.push({ id: DRAFT, from: draft.from, thread: null });
    return list.sort((a, b) => a.from - b.from);
  }, [comments.threads, ranges, suggestions, drafting, draft]);

  // Laid out again when the page does: its size, the zoom, a card's height.
  useEffect(() => {
    const el = column.current;
    if (!el) return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((n) => n + 1));
    };
    const observer = new ResizeObserver(again);
    observer.observe(el);
    if (el.parentElement) observer.observe(el.parentElement);
    for (const card of cards.current.values()) observer.observe(card);
    editor?.on("transaction", again);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      editor?.off("transaction", again);
    };
  }, [editor, items]);

  useLayoutEffect(() => {
    const el = column.current;
    if (!el || !editor || editor.isDestroyed) return;
    const top = el.getBoundingClientRect().top;
    const size = editor.state.doc.content.size;
    const spots: CardSpot[] = items.map((item) => {
      let at = 0;
      try {
        at = editor.view.coordsAtPos(Math.min(item.from, size)).top - top;
      } catch {
        // Laid out on the next pass.
      }
      return { top: at, height: cards.current.get(item.id)?.offsetHeight ?? 96 };
    });
    const activeId = drafting ? DRAFT : active;
    const index = items.findIndex((item) => item.id === activeId);
    const placed = stackCards(spots, index < 0 ? null : index);
    const next = new Map(items.map((item, i) => [item.id, placed[i]!]));
    const bottom = Math.max(0, ...items.map((item, i) => placed[i]! + spots[i]!.height));
    setLayout((before) =>
      before.bottom === bottom &&
      before.tops.size === next.size &&
      [...next].every(([id, value]) => before.tops.get(id) === value)
        ? before
        : { tops: next, bottom },
    );
  }, [editor, items, active, drafting, tick, zoom]);

  return (
    <section
      ref={column}
      aria-label="Comments"
      className="relative shrink-0 self-stretch"
      style={{ width: COMMENT_COLUMN, minHeight: layout.bottom + 24 }}
    >
      {items.map((item) => {
        const placed = tops.get(item.id);
        return (
          <div
            key={item.id}
            ref={(node) => {
              if (node) cards.current.set(item.id, node);
              else cards.current.delete(item.id);
            }}
            className={clsx(
              "absolute transition-[top,translate] duration-150 ease-out motion-reduce:transition-none",
              (item.id === active || item.id === DRAFT) && "-translate-x-2",
            )}
            style={{
              // None until it has a place: from "auto" it appears there, where from 0 it would slide down the page.
              top: placed,
              left: 16,
              width: CARD_WIDTH,
              visibility: placed === undefined ? "hidden" : undefined,
            }}
          >
            {item.thread ? (
              <CommentCard
                thread={item.thread}
                active={item.id === active && !drafting}
                viewerId={viewerId}
                timeZone={timeZone}
                canComment={canComment}
                send={comments.send}
                members={comments.members}
                onActivate={() => onActivate(item.id)}
                onReturn={onReturn}
                spector={spector}
                unsent={unsent[item.id]}
                onUnsent={(next) => onUnsent(item.id, next)}
              />
            ) : item.suggestion ? (
              <SuggestionCard
                suggestion={item.suggestion}
                active={item.id === active && !drafting}
                timeZone={timeZone}
                canReview={canReview}
                onAccept={() => onAccept(item.suggestion!)}
                onReject={() => onReject(item.suggestion!)}
                onActivate={() => onActivate(item.id)}
                onReturn={onReturn}
              />
            ) : (
              // It takes the keyboard once it's placed: a hidden box can't.
              <DraftCard
                members={comments.members}
                onSubmit={onDraftSubmit}
                onCancel={onDraftCancel}
                ready={placed !== undefined}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}

/** The card a new comment is written in. */
function DraftCard({
  members,
  onSubmit,
  onCancel,
  ready,
}: {
  members: DocComments["members"];
  onSubmit: CommentSurfaceProps["onDraftSubmit"];
  onCancel: () => void;
  ready: boolean;
}) {
  return (
    <div
      className="rounded-lg border border-line-strong bg-card p-3 shadow-modal"
      data-thread="draft"
    >
      <Composer
        label="Comment"
        submit="Comment"
        autoFocus={ready}
        members={members}
        assign
        onSubmit={onSubmit}
        onCancel={onCancel}
      />
    </div>
  );
}

/**
 * The comments in a panel: the open threads in the order of their text, or the resolved ones; with a new comment
 * being written, its box at the top. Choosing an open thread whose text is there goes to it. Opened for one thread,
 * it shows the list that one is in, at that one.
 */
export function CommentPanel({
  open,
  onOpenChange,
  showing,
  onShowing,
  editor,
  comments,
  active,
  onActivate,
  drafting,
  onDraftSubmit,
  onDraftCancel,
  viewerId,
  timeZone,
  canComment,
  onReturn,
  onJump,
  suggestions,
  canReview,
  onAccept,
  onReject,
  spector,
  unsent,
  onUnsent,
}: CommentSurfaceProps & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showing: CommentList;
  onShowing: (list: CommentList) => void;
  /** Goes to a thread's text, the panel closing. */
  onJump: (id: string) => void;
}) {
  // As the panel opens, the active thread is in view, however many are above it.
  const atActive = useCallback((node: HTMLDivElement | null) => scrollWithin(node?.querySelector<HTMLElement>("[data-active]"), { block: "nearest" }), []);
  const { ranges } = useRanges(editor);
  const quoteOf = (t: ThreadView) => ({
    text: t.anchor.quote,
    gone: !t.resolvedAt && ranges.get(t.id) === null,
  });
  const threads =
    showing === "open"
      ? inTextOrder(comments.threads, ranges)
      : comments.threads
          .filter((t) => t.resolvedAt)
          .sort((a, b) => b.resolvedAt!.localeCompare(a.resolvedAt!));
  // Open: the threads and the suggestions together, in the order of their text.
  const at = (t: ThreadView) => ranges.get(t.id)?.from ?? Number.POSITIVE_INFINITY;
  const list: ({ thread: ThreadView } | { suggestion: Suggestion })[] =
    showing === "open"
      ? [
          ...threads.map((thread) => ({ thread, from: at(thread) })),
          ...suggestions.map((suggestion) => ({ suggestion, from: suggestion.from })),
        ].sort((a, b) => a.from - b.from)
      : threads.map((thread) => ({ thread }));
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Comments"
      width={400}
      // Escape in a comment box with its list of people open closes the list only, not the panel and its draft.
      onEscapeKeyDown={(event) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target?.getAttribute("aria-autocomplete") === "list" && target.hasAttribute("aria-controls"))
          event.preventDefault();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        onReturn();
      }}
    >
      <div ref={atActive} className="flex flex-col gap-3">
        {drafting ? (
          <div className="rounded-lg border border-line-strong bg-card p-3" data-thread="draft">
            <Composer
              label="Comment"
              submit="Comment"
              autoFocus
              members={comments.members}
              assign
              onSubmit={onDraftSubmit}
              onCancel={onDraftCancel}
            />
          </div>
        ) : null}
        <Segmented
          aria-label="Show"
          size="sm"
          fill
          value={showing}
          onValueChange={onShowing}
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Resolved" },
          ]}
        />
        {list.length ? (
          list.map((entry) => {
            if ("suggestion" in entry) {
              const s = entry.suggestion;
              const id = suggestionCardId(s);
              return (
                <SuggestionCard
                  key={id}
                  suggestion={s}
                  active={id === active}
                  timeZone={timeZone}
                  canReview={canReview}
                  onAccept={() => onAccept(s)}
                  onReject={() => onReject(s)}
                  onActivate={() => onActivate(id)}
                  onJump={() => onJump(id)}
                />
              );
            }
            const { thread } = entry;
            return (
            <CommentCard
              key={thread.id}
              thread={thread}
              active={thread.id === active}
              viewerId={viewerId}
              timeZone={timeZone}
              canComment={canComment}
              send={comments.send}
              members={comments.members}
              quote={quoteOf(thread)}
              onJump={
                !thread.resolvedAt && ranges.get(thread.id) ? () => onJump(thread.id) : undefined
              }
              onActivate={() => onActivate(thread.id)}
              spector={spector}
              unsent={unsent[thread.id]}
              onUnsent={(next) => onUnsent(thread.id, next)}
            />
            );
          })
        ) : (
          <p className="py-6 text-center text-sm text-muted">
            {showing === "open"
              ? comments.loaded
                ? (
                    <>
                      No open comments or suggestions.{" "}
                      <span className="max-sm:hidden">Select text and choose Insert &gt; Comment to add one.</span>
                      <span className="sm:hidden">Select text and press Add comment to add one.</span>
                    </>
                  )
                : "Loading comments…"
              : "No resolved comments."}
          </p>
        )}
      </div>
    </Sheet>
  );
}
