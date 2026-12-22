"use client";

import { describeSuggestion } from "@spector/core/docs";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, IconButton } from "../ui";
import type { Suggestion } from "./extensions/suggestions";

/*
 * Tools > Review suggested edits, as Google Docs has it: a small panel at the top right of the page with how many
 * suggestions there are, Accept all and Reject all, and the arrows that go to each in turn (its text selected, its
 * card active). Accepting and rejecting is for whoever is editing the document; the rest can go through them.
 * Escape, or its close button, gives the text the keyboard back.
 */

export interface SuggestionReviewProps {
  suggestions: readonly Suggestion[];
  canReview: boolean;
  onAcceptAll: () => void;
  onRejectAll: () => void;
  onGoTo: (s: Suggestion) => void;
  onClose: () => void;
}

export function SuggestionReview({
  suggestions,
  canReview,
  onAcceptAll,
  onRejectAll,
  onGoTo,
  onClose,
}: SuggestionReviewProps) {
  const [at, setAt] = useState(-1);
  const panel = useRef<HTMLElement>(null);
  const count = suggestions.length;
  const index = at >= count ? count - 1 : at;
  const current = index >= 0 ? suggestions[index] : undefined;

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>("button:not([disabled])")?.focus();
  }, []);

  // With none left, Accept all and the arrows turn off; the keyboard goes to Close rather than to the page.
  useEffect(() => {
    if (count) return;
    const active = document.activeElement;
    if (active && active !== document.body && !panel.current?.contains(active)) return;
    panel.current?.querySelector<HTMLElement>('button[aria-label="Close"]')?.focus();
  }, [count]);

  const go = (step: 1 | -1) => {
    if (!count) return;
    const next = index < 0 ? (step === 1 ? 0 : count - 1) : (index + step + count) % count;
    setAt(next);
    onGoTo(suggestions[next]!);
  };

  return (
    <section
      ref={panel}
      role="dialog"
      aria-label="Review suggested edits"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
      className="absolute top-3 right-4 z-20 w-72 rounded-lg border border-line-strong bg-card p-3 text-sm text-ink shadow-modal"
    >
      <div className="flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate font-medium">Review suggested edits</h2>
        <IconButton label="Previous suggestion" size="sm" disabled={!count} onClick={() => go(-1)}>
          <ChevronUp className="size-4" />
        </IconButton>
        <IconButton label="Next suggestion" size="sm" disabled={!count} onClick={() => go(1)}>
          <ChevronDown className="size-4" />
        </IconButton>
        <IconButton label="Close" size="sm" onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </div>
      <p className="mt-1 text-ink-2" aria-live="polite">
        {count === 0
          ? "No suggested edits."
          : current
            ? `${index + 1} of ${count}: ${describeSuggestion(current)}`
            : count === 1
              ? "1 suggested edit."
              : `${count} suggested edits.`}
      </p>
      {canReview ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="primary" disabled={!count} onClick={onAcceptAll}>
            Accept all
          </Button>
          <Button size="sm" disabled={!count} onClick={onRejectAll}>
            Reject all
          </Button>
        </div>
      ) : count ? (
        <p className="mt-2 text-xs text-ink-2">Only the person editing can accept or reject suggestions.</p>
      ) : null}
    </section>
  );
}
