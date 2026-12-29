"use client";

import { matchShortcut } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { useShell } from "../shell/shell-context";
import { Button, Checkbox, Dialog, Field, Input, Tip } from "../ui";
import {
  findStateOf,
  revealCurrentMatch,
  setFind,
  startingQuery,
  stepFind,
  type FindState,
} from "./extensions/find-highlight";
import { FindField, useFindState } from "./find-box";
import { replaceAll, replaceCurrent } from "./find-replace";
import { detectPlatform } from "./platform";

/*
 * Edit > Find and replace (⌘⇧H), as Google Docs': Find (with "3 of 12"), Replace with, Match case and
 * Use regular expressions, then Replace and Replace all, Previous and Next. The matches are
 * highlighted in the text behind it as they're typed; Enter in either field goes to the next. In a
 * document that can't be edited it still finds, and Replace and Replace all say why they're off.
 * Closing it ends find, leaving the current match selected; Match case and Use regular expressions
 * end with it, so each opening starts from plain text, as the find box searches.
 */

export interface FindReplaceDialogProps {
  open: boolean;
  editor: Editor | null;
  /** Why the document can't be changed (in the trash, changed elsewhere), or null when it can. */
  readOnlyReason: string | null;
  /** Escape, the corner ×, or a click outside. */
  onClose: () => void;
  /** Where the keyboard goes once it's closed: back to the text. */
  onCloseAutoFocus?: (event: Event) => void;
}

export function FindReplaceDialog({
  open,
  editor,
  readOnlyReason,
  onClose,
  onCloseAutoFocus,
}: FindReplaceDialogProps) {
  const { notify } = useShell();
  const [platform] = useState(detectPlatform);
  const find = useFindState(editor);
  const findInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");

  // Each opening starts from the selection, or the last search; the replacement is kept.
  const [shown, setShown] = useState(false);
  if (shown !== open) {
    setShown(open);
    if (open && editor) setQuery(startingQuery(editor));
  }
  const live = open && editor ? editor : null;

  // What's typed is searched for at once, with the options set.
  useEffect(() => {
    if (!live) return;
    setFind(live, query, findStateOf(live.state).options);
    revealCurrentMatch(live);
  }, [live, query]);

  const options = find?.options ?? { matchCase: false, regex: false };
  const setOption = (name: keyof FindState["options"], on: boolean) => {
    if (!live) return;
    setFind(live, query, { ...options, [name]: on });
    revealCurrentMatch(live);
  };
  const step = (by: 1 | -1) => {
    if (!live) return;
    stepFind(live, by);
    revealCurrentMatch(live);
  };

  const matches = find?.active ? find.matches.length : 0;
  // A live search cut short before its first match ("0 of 0+") may still have matches further on.
  const cutShort = Boolean(find?.active && find.cut);
  const nothing = "There's nothing to replace";
  const blockedOne = readOnlyReason ?? (matches ? null : nothing);
  const blockedAll = readOnlyReason ?? (matches || cutShort ? null : nothing);
  const replaceOne = () => {
    if (!live || blockedOne) return;
    if (replaceCurrent(live, replacement)) revealCurrentMatch(live);
  };
  const replaceEvery = () => {
    if (!live || blockedAll) return;
    const { replaced, more } = replaceAll(live, replacement);
    if (!replaced) {
      notify(
        more
          ? "Nothing replaced: this search is too slow on this document. Try a simpler one."
          : "No matches to replace",
      );
      return;
    }
    notify(
      `Replaced ${replaced.toLocaleString("en-US")} ${replaced === 1 ? "match" : "matches"}${
        more ? ". Stopped before the end: Replace all again to go on." : ""
      }`,
    );
  };

  /** Enter in a field goes to the next match, Shift+Enter the one before; ⌘F is the Find field. */
  const onFieldKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
      return;
    }
    const id = matchShortcut(event.nativeEvent, platform);
    if (id === "find") {
      event.preventDefault();
      findInput.current?.focus();
      findInput.current?.select();
    } else if (id === "replace") {
      event.preventDefault();
      replaceInput.current?.focus();
      replaceInput.current?.select();
    } else if (id === "find_next" || id === "find_previous") {
      event.preventDefault();
      step(id === "find_next" ? 1 : -1);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Find and replace"
      width={480}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        findInput.current?.focus();
        findInput.current?.select();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <div className="mr-auto flex gap-2">
            <Guarded reason={blockedOne} hint="Replace this match" onPress={replaceOne}>
              Replace
            </Guarded>
            <Guarded reason={blockedAll} hint="Replace every match" onPress={replaceEvery}>
              Replace all
            </Guarded>
          </div>
          <Button disabled={!matches} onClick={() => step(-1)}>
            Previous
          </Button>
          <Button variant="primary" disabled={!matches} onClick={() => step(1)}>
            Next
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Find">
          {({ id }) => (
            <FindField
              inputRef={findInput}
              id={id}
              value={query}
              onValueChange={setQuery}
              onKeyDown={onFieldKey}
              find={find}
            />
          )}
        </Field>
        <Field label="Replace with">
          {({ id }) => (
            <Input
              ref={replaceInput}
              id={id}
              value={replacement}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={onFieldKey}
            />
          )}
        </Field>
        <div className="flex flex-col gap-2.5">
          <label className="flex items-center gap-2.5 text-sm text-ink">
            <Checkbox
              checked={options.matchCase}
              onCheckedChange={(on) => setOption("matchCase", on === true)}
            />
            Match case
          </label>
          <label className="flex items-center gap-2.5 text-sm text-ink">
            <Checkbox
              checked={options.regex}
              onCheckedChange={(on) => setOption("regex", on === true)}
            />
            Use regular expressions
          </label>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * A button that can be off for a reason, said in its tooltip. Off, it keeps its place in the tab
 * order, so the reason can be read, and it stays the same button, so the keyboard stays on it.
 */
function Guarded({
  reason,
  hint,
  onPress,
  children,
}: {
  reason: string | null;
  /** What it does, in its tooltip while it's on. */
  hint: string;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tip label={reason ?? hint}>
      <Button
        aria-disabled={reason ? true : undefined}
        className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
        onClick={() => {
          if (!reason) onPress();
        }}
      >
        {children}
      </Button>
    </Tip>
  );
}
