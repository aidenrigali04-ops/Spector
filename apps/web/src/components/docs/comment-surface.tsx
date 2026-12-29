"use client";

import type { CommentAnchor, PassageLink } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";
import { CommentMargin, CommentPanel, suggestionCardId, type CommentList } from "./comment-margin";
import type { CommentSpector, UnsentReply } from "./comment-spector";
import { useDocComments, type DocComments, type ThreadView } from "./comments-data";
import {
  commentRanges,
  commentTarget,
  setActiveComment,
  setCommentDraft,
  setCommentThreads,
  threadAt,
} from "./extensions/comments";
import {
  acceptSuggestion,
  rejectSuggestion,
  suggestionAt,
  type Suggestion,
} from "./extensions/suggestions";
import { useSuggestions } from "./suggestion-card";

/*
 * The editor's comments, as one piece the page lays out: the threads (comments-data.ts) and their highlights
 * (extensions/comments.ts), which thread is active, and a new comment being written. A thread is active when
 * its card is chosen or the cursor goes into its text, as in Google Docs; leaving its text leaves it. Insert >
 * Comment comments on what's selected, or the word at the cursor. Beside the page when the page says there's
 * room (`beside`), else in the comment panel; Open comment history is always the panel. The suggestions'
 * cards (Suggesting mode) are among the threads', active the same way. In Viewing there's nothing beside the page.
 * A reply typed and not posted is kept with its thread: looking at the text folds the card, and closes the panel.
 */

export interface CommentSurface {
  comments: DocComments;
  /** How many threads are open. */
  open: number;
  /** Whether the margin has something to show: an open thread, or a new comment. */
  wantsMargin: boolean;
  addComment: () => void;
  /** A thread active and in view, beside its text or in the comment list (a notice's link, a point of an answer's). */
  openThread: (id: string) => void;
  openPanel: () => void;
  /** The margin beside the page, at a zoom; null when the comments aren't beside it. */
  margin: (zoom: number) => React.ReactNode;
  /** The comment panel (closed until opened). */
  panel: React.ReactNode;
  /** The document's suggestions, in the order of their text. */
  suggestions: readonly Suggestion[];
  /** A suggestion's text selected and in view, its card active. */
  goToSuggestion: (s: Suggestion) => void;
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
  canReview,
  viewing,
  spector = null,
}: {
  docId: string;
  editor: Editor | null;
  beside: boolean;
  canComment: boolean;
  /** Whether this person can accept or reject suggestions now (editing, not in Viewing). */
  canReview: boolean;
  /** View > Mode is Viewing: the comments aren't shown. */
  viewing: boolean;
  viewerId: string;
  timeZone: string;
  notify: (message: string) => void;
  focusText: () => void;
  /** Spector in the threads; null where that's off. */
  spector?: CommentSpector | null;
}): CommentSurface {
  const comments = useDocComments(docId, notify);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ anchor: CommentAnchor } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [showing, setShowing] = useState<CommentList>("open");
  const [unsent, setUnsent] = useState<Readonly<Record<string, UnsentReply>>>({});
  const keepUnsent = useCallback((thread: string, next: UnsentReply) => setUnsent((all) => ({ ...all, [thread]: next })), []);
  const drafting = draft !== null;
  const suggestions = useSuggestions(editor);
  const suggestionsNow = useRef(suggestions);
  useEffect(() => {
    suggestionsNow.current = suggestions;
  });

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
      const pos = editor.state.selection.from;
      const suggestion = suggestionAt(suggestionsNow.current, pos);
      setActive(threadAt(editor.state, pos) ?? (suggestion ? suggestionCardId(suggestion) : null));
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
  const cardIds = useMemo(
    () => new Set([...openIds, ...suggestions.map(suggestionCardId)]),
    [openIds, suggestions],
  );
  if (active && !cardIds.has(active) && !panelOpen) setActive(null);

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
    async (body: string, assignee?: string) => {
      if (!draft) return false;
      const made = await comments.send({
        op: "add",
        anchor: draft.anchor,
        body,
        ...(assignee ? { assignee } : {}),
      });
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

  /** Text selected and scrolled into view, a card active. */
  const select = useCallback(
    (range: { from: number; to: number }, id: string) => {
      if (!editor || editor.isDestroyed) return;
      const size = editor.state.doc.content.size;
      const from = Math.min(range.from, size);
      const to = Math.min(Math.max(range.to, from), size);
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, from, to)));
      setActive(id);
      requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const node = editor.view.domAtPos(from).node;
        const el = node instanceof HTMLElement ? node : node.parentElement;
        if (el) scrollWithin(el, { block: "center" });
      });
    },
    [editor],
  );

  // From the panel to a thread's or a suggestion's text: selected, scrolled into view, its card active. The
  // panel's closing gives the text the keyboard.
  const jump = useCallback(
    (id: string) => {
      setPanelOpen(false);
      if (!editor || editor.isDestroyed) return;
      const suggestion = suggestionsNow.current.find((s) => suggestionCardId(s) === id);
      const range = suggestion ?? commentRanges(editor.state).get(id);
      if (range) select(range, id);
    },
    [editor, select],
  );

  const goToSuggestion = useCallback(
    (s: Suggestion) => select(s, suggestionCardId(s)),
    [select],
  );

  // Accepting or rejecting changes the text: the card goes, and the keyboard goes back to the text.
  const review = useCallback(
    (s: Suggestion, accept: boolean) => {
      if (!editor || editor.isDestroyed) return;
      const done = accept ? acceptSuggestion(editor, s) : rejectSuggestion(editor, s);
      if (!done) notify(accept ? "Couldn't accept that suggestion." : "Couldn't reject that suggestion.");
      setActive(null);
      focusText();
    },
    [editor, notify, focusText],
  );

  // A notice's link (/docs/<id>?comment=<thread>), or a point's in an answer: the thread active, its text selected when
  // it's there, and its card in view: beside the page where cards are, else in the comment list.
  const { threads } = comments;
  const openThread = useCallback(
    (id: string) => {
      const range = editor && !editor.isDestroyed ? commentRanges(editor.state).get(id) : null;
      const resolved = threads.some((t) => t.id === id && t.resolvedAt);
      if (range && !resolved && beside && !viewing) return jump(id);
      if (range && !resolved) select(range, id);
      setActive(id);
      setShowing(resolved ? "resolved" : "open");
      setPanelOpen(true);
    },
    [editor, jump, select, threads, beside, viewing],
  );

  // Beside the page, a passage is read with the reply that rests on it still open, wherever the passage is.
  const goBeside = (link: PassageLink) => {
    const shown = spector?.onGoTo(link) ?? false;
    if (shown) setActive(active);
    return shown;
  };

  /** What takes the keyboard once the panel has closed, in place of the text. */
  const onceClosed = useRef<(() => void) | null>(null);
  /** Closes the panel that covers the text, then does this in it. What it says when it can't is for the page. */
  const afterPanel = (act: () => string | null) => {
    onceClosed.current = () => {
      const why = act();
      if (!why) return;
      notify(why);
      focusText();
    };
    setPanelOpen(false);
  };
  const inPanel: CommentSpector | null = spector && {
    ...spector,
    onGoTo: (link) => {
      afterPanel(() => (spector.onGoTo(link) ? null : "Those words have changed since Spector read them."));
      return true;
    },
    change: spector.change && {
      refused: spector.change.refused,
      open: (thread) =>
        afterPanel(() => {
          const why = spector.change!.refused(thread);
          if (!why) spector.change!.open(thread);
          return why;
        }),
    },
  };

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
    suggestions,
    canReview,
    onAccept: (s: Suggestion) => review(s, true),
    onReject: (s: Suggestion) => review(s, false),
    unsent,
    onUnsent: keepUnsent,
  };
  const open = openIds.size;
  const wantsMargin = !viewing && (open > 0 || suggestions.length > 0 || drafting);
  return {
    comments,
    open,
    wantsMargin,
    addComment,
    openThread,
    openPanel: () => setPanelOpen(true),
    suggestions,
    goToSuggestion,
    margin: (zoom) =>
      beside && wantsMargin && !panelOpen ? (
        <CommentMargin {...shared} spector={spector && { ...spector, onGoTo: goBeside }} onReturn={returnToText} zoom={zoom} />
      ) : null,
    panel: (
      <CommentPanel
        {...shared}
        spector={inPanel}
        showing={showing}
        onShowing={setShowing}
        open={panelOpen}
        onOpenChange={(next) => {
          setPanelOpen(next);
          if (!next && drafting && !beside) endDraft();
        }}
        onReturn={() => {
          const next = onceClosed.current;
          onceClosed.current = null;
          (next ?? focusText)();
        }}
        onJump={jump}
      />
    ),
  };
}
