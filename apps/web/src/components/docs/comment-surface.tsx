"use client";

import type { CommentAnchor } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { useCallback, useEffect, useMemo, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { CommentMargin, CommentPanel } from "./comment-margin";
import { useDocComments, type DocComments } from "./comments-data";
import {
  commentRanges,
  commentTarget,
  setActiveComment,
  setCommentDraft,
  setCommentThreads,
  threadAt,
} from "./extensions/comments";

/*
 * The editor's comments, as one piece the page lays out: the threads (comments-data.ts) and their highlights
 * (extensions/comments.ts), which thread is active, and a new comment being written. A thread is active when
 * its card is chosen or the cursor goes into its text, as in Google Docs; leaving its text leaves it. Insert >
 * Comment comments on what's selected, or the word at the cursor. Beside the page when the page says there's
 * room (`beside`), else in the comment panel; Open comment history is always the panel.
 */

export interface CommentSurface {
  comments: DocComments;
  /** How many threads are open. */
  open: number;
  /** Whether the margin has something to show: an open thread, or a new comment. */
  wantsMargin: boolean;
  addComment: () => void;
  openPanel: () => void;
  /** The margin beside the page, at a zoom; null when the comments aren't beside it. */
  margin: (zoom: number) => React.ReactNode;
  /** The comment panel (closed until opened). */
  panel: React.ReactNode;
}

export function useCommentSurface({
  docId,
  editor,
  beside,
  canComment,
  viewerId,
  timeZone,
  notify,
  focusText,
}: {
  docId: string;
  editor: Editor | null;
  beside: boolean;
  canComment: boolean;
  viewerId: string;
  timeZone: string;
  notify: (message: string) => void;
  focusText: () => void;
}): CommentSurface {
  const comments = useDocComments(docId, notify);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ anchor: CommentAnchor } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const drafting = draft !== null;

  // The threads into the highlights, as they arrive.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    setCommentThreads(
      editor.view,
      comments.threads.map((t) => ({
        id: t.id,
        anchor: t.anchor,
        resolved: t.resolvedAt !== null,
      })),
    );
  }, [editor, comments.threads]);

  // The cursor into a thread's text makes it active; out of every thread's, none is.
  useEffect(() => {
    if (!editor) return;
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.selectionSet || editor.isDestroyed) return;
      setActive(threadAt(editor.state, editor.state.selection.from));
    };
    editor.on("transaction", onTransaction);
    return () => void editor.off("transaction", onTransaction);
  }, [editor]);

  // The active thread's text in amber.
  useEffect(() => {
    if (editor && !editor.isDestroyed) setActiveComment(editor.view, drafting ? null : active);
  }, [editor, active, drafting]);

  // A thread that's gone (deleted, resolved) isn't active.
  const openIds = useMemo(
    () => new Set(comments.threads.filter((t) => !t.resolvedAt).map((t) => t.id)),
    [comments.threads],
  );
  if (active && !openIds.has(active) && !panelOpen) setActive(null);

  const endDraft = useCallback(() => {
    setDraft(null);
    if (editor && !editor.isDestroyed) setCommentDraft(editor.view, null);
  }, [editor]);

  const addComment = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    if (!canComment) return notify("This document is in the trash. Restore it to comment.");
    const target = commentTarget(editor.state);
    if (!target) return notify("Select some text to comment on");
    setCommentDraft(editor.view, { from: target.from, to: target.to });
    setDraft({ anchor: target.anchor });
    setActive(null);
    if (!beside) setPanelOpen(true);
  }, [editor, canComment, beside, notify]);

  const submitDraft = useCallback(
    async (body: string) => {
      if (!draft) return false;
      const made = await comments.send({ op: "add", anchor: draft.anchor, body });
      if (typeof made !== "string") return false;
      endDraft();
      setActive(made);
      return made;
    },
    [draft, comments, endDraft],
  );

  const cancelDraft = useCallback(() => {
    endDraft();
    focusText();
  }, [endDraft, focusText]);

  // Back to the text from a card: the cursor at the end of its thread's text, so the thread stays active.
  const returnToText = useCallback(() => {
    if (editor && !editor.isDestroyed && active) {
      const range = commentRanges(editor.state).get(active);
      if (range)
        editor.view.dispatch(
          editor.state.tr.setSelection(TextSelection.create(editor.state.doc, range.to)),
        );
    }
    focusText();
  }, [editor, active, focusText]);

  // From the panel to a thread's text: selected, scrolled into view, the thread active. The panel's closing
  // gives the text the keyboard.
  const jump = useCallback(
    (id: string) => {
      setPanelOpen(false);
      if (!editor || editor.isDestroyed) return;
      const range = commentRanges(editor.state).get(id);
      if (!range) return;
      editor.view.dispatch(
        editor.state.tr.setSelection(TextSelection.create(editor.state.doc, range.from, range.to)),
      );
      setActive(id);
      requestAnimationFrame(() => {
        const node = editor.view.domAtPos(range.from).node;
        const el = node instanceof HTMLElement ? node : node.parentElement;
        if (el) scrollWithin(el, { block: "center" });
      });
    },
    [editor],
  );

  const shared = {
    editor,
    comments,
    active,
    onActivate: setActive,
    drafting,
    onDraftSubmit: submitDraft,
    onDraftCancel: cancelDraft,
    viewerId,
    timeZone,
    canComment,
  };
  const open = openIds.size;
  return {
    comments,
    open,
    wantsMargin: open > 0 || drafting,
    addComment,
    openPanel: () => setPanelOpen(true),
    margin: (zoom) =>
      beside && (open > 0 || drafting) && !panelOpen ? (
        <CommentMargin {...shared} onReturn={returnToText} zoom={zoom} />
      ) : null,
    panel: (
      <CommentPanel
        {...shared}
        open={panelOpen}
        onOpenChange={(next) => {
          setPanelOpen(next);
          if (!next && drafting && !beside) endDraft();
        }}
        onReturn={focusText}
        onJump={jump}
      />
    ),
  };
}
