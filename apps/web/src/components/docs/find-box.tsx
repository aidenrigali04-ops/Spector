"use client";

import { MAX_MATCHES, keysFor, matchShortcut } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { clsx } from "clsx";
import { ChevronDown, ChevronUp, Replace, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { IconButton } from "../ui";
import {
  findStateOf,
  revealCurrentMatch,
  setFind,
  stepFind,
  type FindState,
} from "./extensions/find-highlight";
import { detectPlatform } from "./platform";

/*
 * Google Docs' find box (⌘F), at the top right of the page: the query, "3 of 12", the previous and
 * next match, Find and replace, and Close. Every match is highlighted as it's typed; Enter goes to
 * the next (Shift+Enter the one before), going round; Escape closes it and leaves the current match
 * selected in the text. It searches with the options Find and replace last set. ⌘F in it selects
 * the query again, and ⌘⇧H opens Find and replace with it.
 */

/** Find's state in the editor, as it changes; null without an editor. */
export function useFindState(editor: Editor | null): FindState | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!editor) return () => undefined;
      editor.on("transaction", onChange);
      return () => void editor.off("transaction", onChange);
    },
    [editor],
  );
  const read = () => (editor && !editor.isDestroyed ? findStateOf(editor.state) : null);
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * What find starts from: the selected words (on one line, as Google Docs takes them), or else the
 * last query.
 */
export function startingQuery(editor: Editor): string {
  const { selection, doc } = editor.state;
  if (!selection.empty && selection.$from.sameParent(selection.$to)) {
    const text = doc.textBetween(selection.from, selection.to);
    if (text.trim() && text.length <= 200) return text;
  }
  return findStateOf(editor.state).query;
}

const count = (n: number) => n.toLocaleString("en-US");

/** "3 of 12", "0 of 0", "1 of 10,000+", or why there are none. */
function statusOf(find: FindState | null): string {
  if (!find?.active || !find.query) return "";
  if (find.invalid) return "Invalid expression";
  const total = `${count(find.matches.length)}${find.matches.length >= MAX_MATCHES ? "+" : ""}`;
  return `${count(find.current + 1)} of ${total}`;
}

/** The query field, with how many matches there are inside it at the right, as Google Docs has it. */
export function FindField({
  inputRef,
  id,
  label,
  value,
  onValueChange,
  onKeyDown,
  find,
  className,
}: {
  inputRef: React.Ref<HTMLInputElement>;
  id?: string;
  /** The field's name when no label is drawn for it. */
  label?: string;
  value: string;
  onValueChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  find: FindState | null;
  className?: string;
}) {
  const statusId = useId();
  const status = statusOf(find);
  const invalid = Boolean(find?.active && find.invalid);
  return (
    <div
      className={clsx(
        "flex h-8 min-w-0 items-center rounded-md border bg-paper shadow-xs transition-[border-color,box-shadow] duration-[var(--dur-fast)] focus-within:border-cta focus-within:shadow-focus",
        invalid ? "border-danger" : "border-line-strong",
        className,
      )}
    >
      <input
        ref={inputRef}
        id={id}
        aria-label={label}
        aria-describedby={statusId}
        aria-invalid={invalid || undefined}
        value={value}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-sm text-ink outline-none max-sm:text-base"
      />
      <span
        id={statusId}
        role="status"
        className={clsx(
          "shrink-0 pr-2.5 text-xs whitespace-nowrap tabular-nums",
          invalid ? "text-danger" : "text-muted",
        )}
      >
        {status}
      </span>
    </div>
  );
}

export interface FindBoxProps {
  editor: Editor;
  /** Escape or Close: find ends, the current match selected, and the text has the keyboard again. */
  onClose: () => void;
  /** Find and replace, with this query. */
  onOpenReplace: () => void;
}

/** The box. Each ⌘F makes it anew (the page keys it), from the selection then. */
export function FindBox({ editor, onClose, onOpenReplace }: FindBoxProps) {
  const [platform] = useState(detectPlatform);
  const input = useRef<HTMLInputElement>(null);
  const find = useFindState(editor);
  const [query, setQuery] = useState(() => startingQuery(editor));
  const matches = find?.matches.length ?? 0;

  // What's typed is searched for at once, with the options last set.
  useEffect(() => {
    setFind(editor, query, findStateOf(editor.state).options);
    revealCurrentMatch(editor);
  }, [editor, query]);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const step = (by: 1 | -1) => {
    stepFind(editor, by);
    revealCurrentMatch(editor);
  };

  return (
    <div
      role="search"
      aria-label="Find"
      className="absolute top-2 right-6 z-[var(--z-sticky)] flex max-w-[calc(100%-2rem)] items-center gap-0.5 rounded-lg bg-card p-1.5 shadow-float"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          return;
        }
        const id = matchShortcut(event.nativeEvent, platform);
        if (id === "find") {
          event.preventDefault();
          input.current?.focus();
          input.current?.select();
        } else if (id === "replace") {
          event.preventDefault();
          onOpenReplace();
        }
      }}
    >
      <FindField
        inputRef={input}
        label="Find in document"
        value={query}
        onValueChange={setQuery}
        find={find}
        className="w-64 max-w-full"
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          step(event.shiftKey ? -1 : 1);
        }}
      />
      <IconButton label="Previous" size="sm" disabled={!matches} onClick={() => step(-1)}>
        <ChevronUp aria-hidden />
      </IconButton>
      <IconButton label="Next" size="sm" disabled={!matches} onClick={() => step(1)}>
        <ChevronDown aria-hidden />
      </IconButton>
      <IconButton
        label="Find and replace"
        shortcut={keysFor("replace", platform) ?? undefined}
        size="sm"
        aria-haspopup="dialog"
        onClick={onOpenReplace}
      >
        <Replace aria-hidden />
      </IconButton>
      <IconButton label="Close" shortcut="Esc" size="sm" onClick={onClose}>
        <X aria-hidden />
      </IconButton>
    </div>
  );
}
