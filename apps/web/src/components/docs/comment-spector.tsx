"use client";

import { REPLY_WORDS_MAX, type CommentReply, type PassageLink } from "@spector/core/docs";
import { PencilLine, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui";
import type { ThreadView } from "./comments-data";
import { PassageButton } from "./passage-button";

/*
 * Spector in a comment thread (Slice 8, Task 45), under the box a reply is typed in: a reply drafted into that box, for
 * the person to change and post, and the change the thread asks for, opened at its words as a suggestion to read first.
 * Neither posts a reply, resolves the thread or changes the text by itself.
 */

export interface CommentSpector {
  docId: string;
  /** Saves what's typed in the document, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  /** Told which save of the document a reply was read from. */
  onRead: (revision: number) => void;
  /** Shows a passage in the text; false when its words are gone. */
  onGoTo: (link: PassageLink) => boolean;
  /** The change a thread asks for. Null where Spector changes nothing. */
  change: {
    /** What to say when it can't be made now, else null. */
    refused: (thread: ThreadView) => string | null;
    open: (thread: ThreadView) => void;
  } | null;
}

/** A reply Spector drafted, and the person's own words it was drafted from. */
type Drafted = Extract<CommentReply, { status: "drafted" }> & { typed: string };

/** A reply not posted yet: it waits for its thread to be opened again (comment-surface.tsx). */
export interface UnsentReply {
  text: string;
  drafted: Drafted | null;
}

/** The box the reply is typed in. */
export interface ReplyBox {
  unsent: UnsentReply;
  set: (next: UnsentReply) => void;
  focus: () => void;
}

const SAY = {
  too_long: "This document is too long for Spector to read at once.",
  refused: "Spector can't help with this reply.",
} as const;
const FAILED = "Spector couldn't draft a reply. Try again.";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const TYPED_ON = "You typed more while Spector was writing, so your words were left as they are. Ask again to use them.";

/** Mounted anew once the box is cancelled or posted, which stops what's being written and takes back what was said. */
export function ReplyWithSpector({ spector, thread, box }: { spector: CommentSpector; thread: ThreadView; box: ReplyBox }) {
  const { text, drafted } = box.unsent;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const now = useRef(box);
  useEffect(() => {
    now.current = box;
  });
  useEffect(() => () => running.current?.abort(), []);
  // A draft nobody touched isn't their words: another is written from what they typed for the first.
  const asDrafted = drafted !== null && text === drafted.reply;
  const words = asDrafted ? drafted.typed : text;

  const stop = () => {
    running.current?.abort();
    setBusy(false);
    box.focus();
  };
  const ask = async () => {
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setNote(null);
    // The button pressed becomes Stop: the keyboard waits in the box.
    box.focus();
    const done = (say: string | null) => {
      if (controller.signal.aborted) return;
      setBusy(false);
      setNote(say);
    };
    try {
      const unsaved = await spector.settle();
      if (controller.signal.aborted) return;
      if (unsaved) return done(unsaved);
      const response = await fetch(`/api/docs/${spector.docId}/comment-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ comment: thread.id, ...(words.trim() ? { words: words.trim() } : {}) }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { reply?: CommentReply; revision?: number; error?: string } | null;
      if (controller.signal.aborted) return;
      if (response.ok && body?.revision) spector.onRead(body.revision);
      const reply = response.ok ? body?.reply : undefined;
      if (!reply) return done(body?.error ?? FAILED);
      if (reply.status !== "drafted") return done(reply.status === "declined" ? reply.why : SAY[reply.status]);
      if (now.current.unsent.text !== text) return done(TYPED_ON);
      // What was to be checked in the last draft still is, where they left it in and it came back.
      const unsure = [...new Set([...reply.unsure, ...(asDrafted ? [] : (drafted?.unsure ?? [])).filter((said) => reply.reply.includes(said))])];
      // An emptied box has nothing to go back to: what they typed before is kept.
      now.current.set({ text: reply.reply, drafted: { ...reply, unsure, typed: words.trim() ? words : (drafted?.typed ?? "") } });
      done(null);
      // Unless they've gone on to something else meanwhile.
      if (root.current?.closest("form")?.contains(document.activeElement)) now.current.focus();
    } catch {
      done(OFFLINE);
    }
  };

  const tooMuch = words.trim().length > REPLY_WORDS_MAX;
  // An emptied box has no draft in it. Once they've changed one, only what's still there is to be checked.
  const draft = text.trim() ? drafted : null;
  const unsure = draft?.unsure.filter((said) => text.includes(said)) ?? [];
  const change = thread.resolvedAt ? null : spector.change;
  return (
    <div ref={root} className="mt-2 flex flex-col items-start gap-1.5">
      <div className="flex flex-wrap items-center gap-1">
        {busy ? (
          <Button type="button" size="sm" variant="ghost" onClick={stop}>
            Stop
          </Button>
        ) : (
          <Button type="button" size="sm" variant="ghost" disabled={tooMuch} title={tooMuch ? "What you've typed is already long." : "From the document, the thread and what you've typed"} onClick={() => void ask()}>
            <Sparkles aria-hidden />
            Draft a reply
          </Button>
        )}
        {change && !busy ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Opens as a suggestion, for you to read first"
            onClick={() => {
              const why = change.refused(thread);
              setNote(why);
              if (!why) change.open(thread);
            }}
          >
            <PencilLine aria-hidden />
            Make this change
          </Button>
        ) : null}
        {drafted?.typed.trim() && text !== drafted.typed && !busy ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              box.set({ text: drafted.typed, drafted: null });
              setNote(null);
              box.focus();
            }}
          >
            Back to my words
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-xs text-ink-2 empty:hidden">
        {busy ? "Reading the document…" : (note ?? (draft ? "Drafted by Spector. Read it before you post it." : null))}
      </p>
      {draft?.from.length ? (
        <p className="flex max-w-full flex-wrap gap-x-3 gap-y-1">
          {draft.from.map((link) => (
            <PassageButton key={link.index} link={link} onGoTo={(to) => void (spector.onGoTo(to) || setNote("Those words have changed since Spector read them."))} />
          ))}
        </p>
      ) : null}
      {unsure.length ? <p className="text-xs text-chip-warn-ink">Check against the text: {unsure.join(", ")}</p> : null}
    </div>
  );
}
