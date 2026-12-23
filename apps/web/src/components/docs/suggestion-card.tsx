"use client";

import { describeSuggestion, keptTime, suggestionColor } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { Check, X } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";
import { Avatar, IconButton } from "../ui";
import { showsSuggestions, suggestionsIn, type Suggestion } from "./extensions/suggestions";
import { holdFocusOnButtons } from "./card-press";

/*
 * A suggestion's card, as Google Docs draws one beside the text: who suggested it and when, what it does (Add:
 * “…”, Delete: “…”, Replace: “…” with “…”), and Accept and Reject for whoever can edit the document now. Its text
 * in the document is in its author's color, as the card's line beside it is.
 */

const EMPTY: readonly Suggestion[] = [];

const sameList = (a: readonly Suggestion[], b: readonly Suggestion[]) =>
  a.length === b.length &&
  a.every((s, i) => {
    const t = b[i]!;
    return (
      s.key === t.key &&
      s.from === t.from &&
      s.to === t.to &&
      s.inserted === t.inserted &&
      s.deleted === t.deleted &&
      s.name === t.name &&
      s.settings.join() === t.settings.join()
    );
  });

/** The suggestions of one editor, as a store: read again a frame after its text changes. */
function suggestionStore(editor: Editor | null) {
  let list: readonly Suggestion[] = EMPTY;
  const read = () => {
    if (!editor || editor.isDestroyed) return false;
    const next = showsSuggestions(editor) ? suggestionsIn(editor.state.doc) : EMPTY;
    if (sameList(list, next)) return false;
    list = next;
    return true;
  };
  return {
    get: () => list,
    subscribe: (changed: () => void) => {
      if (!editor) return () => undefined;
      let frame = 0;
      const onTransaction = ({ transaction }: { transaction: Transaction }) => {
        if (!transaction.docChanged || frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (read()) changed();
        });
      };
      editor.on("transaction", onTransaction);
      // What came before this subscription.
      if (read()) changed();
      return () => {
        cancelAnimationFrame(frame);
        editor.off("transaction", onTransaction);
      };
    },
  };
}

/**
 * The document's suggestions, read again a frame after the text changes, and only when the editor shows one
 * (a 300-page agreement with none is never walked).
 */
export function useSuggestions(editor: Editor | null): readonly Suggestion[] {
  const store = useMemo(() => suggestionStore(editor), [editor]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export interface SuggestionCardProps {
  suggestion: Suggestion;
  active: boolean;
  timeZone: string;
  /** Whether this person can accept or reject it now: editing the document, not in Viewing. */
  canReview: boolean;
  onAccept: () => void;
  onReject: () => void;
  onActivate: () => void;
  /** Back to the text, with the keyboard. */
  onReturn?: () => void;
  /** Goes to its text (the panel's cards). */
  onJump?: () => void;
}

export function SuggestionCard({
  suggestion,
  active,
  timeZone,
  canReview,
  onAccept,
  onReject,
  onActivate,
  onReturn,
  onJump,
}: SuggestionCardProps) {
  const name = suggestion.name ?? "Former member";
  const said = describeSuggestion(suggestion);
  const color = suggestionColor(suggestion.by);
  return (
    <article
      aria-label={`Suggestion by ${name}`}
      data-suggestion-card={suggestion.key}
      data-active={active || undefined}
      tabIndex={0}
      onClick={onActivate}
      onFocus={onActivate}
      onMouseDown={holdFocusOnButtons}
      onKeyDown={(event) => {
        if (event.key === "Escape" && onReturn && !event.defaultPrevented) {
          event.preventDefault();
          onReturn();
        }
      }}
      className={clsx(
        "rounded-lg border border-l-4 bg-card p-3 text-sm text-ink transition-shadow focus-visible:outline-2 focus-visible:outline-cta",
        active
          ? "border-line-strong shadow-modal"
          : "cursor-pointer border-line shadow-button hover:shadow-modal",
      )}
      style={{ borderLeftColor: color }}
    >
      <div className="flex items-start gap-2">
        <Avatar name={name} size="sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium text-ink">{name}</p>
          {suggestion.madeAt ? (
            <p className="text-xs text-ink-2">
              <time dateTime={suggestion.madeAt.toISOString()}>
                {keptTime(suggestion.madeAt, timeZone)}
              </time>
            </p>
          ) : null}
        </div>
        {canReview ? (
          <div className="-mt-1 -mr-1 flex shrink-0 items-center">
            <IconButton
              label="Accept suggestion"
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onAccept();
              }}
            >
              <Check className="size-4" />
            </IconButton>
            <IconButton
              label="Reject suggestion"
              size="sm"
              onClick={(event) => {
                event.stopPropagation();
                onReject();
              }}
            >
              <X className="size-4" />
            </IconButton>
          </div>
        ) : null}
      </div>
      {onJump ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onJump();
          }}
          className="mt-2 block text-left break-words hover:underline"
        >
          {said}
        </button>
      ) : (
        <p className="mt-2 break-words">{said}</p>
      )}
    </article>
  );
}
