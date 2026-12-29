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
  /** Opens the change a thread asks for. What to say when it can't be, else null. Null where Spector changes nothing. */
  change: ((thread: ThreadView) => string | null) | null;
}

/** The box the reply is typed in. */
export interface ReplyBox {
  text: string;
  setText: (text: string) => void;
  focus: () => void;
}

const SAY = {
  too_long: "This document is too long for Spector to read at once.",
  refused: "Spector can't help with this reply.",
} as const;
const FAILED = "Spector couldn't draft a reply. Try again.";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const TYPED_ON = "You typed more while Spector was writing, so your words were left as they are. Ask again to use them.";

type Drafted = Extract<CommentReply, { status: "drafted" }> & { /** What was in the box before. */ typed: string };

export function ReplyWithSpector({ spector, thread, box }: { spector: CommentSpector; thread: ThreadView; box: ReplyBox }) {
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Drafted | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const running = useRef<AbortController | null>(null);
  const now = useRef(box);
  useEffect(() => {
    now.current = box;
  });
  useEffect(() => () => running.current?.abort(), []);
  // Posted, or cleared: what was said of it goes too.
  if (draft && !box.text.trim()) setDraft(null);

  const stop = () => {
    running.current?.abort();
    setBusy(false);
    box.focus();
  };
  const ask = async () => {
    const controller = new AbortController();
    running.current = controller;
    const typed = box.text;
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
        body: JSON.stringify({ comment: thread.id, ...(typed.trim() ? { words: typed.trim() } : {}) }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { reply?: CommentReply; revision?: number; error?: string } | null;
      if (controller.signal.aborted) return;
      if (response.ok && body?.revision) spector.onRead(body.revision);
      const reply = response.ok ? body?.reply : undefined;
      if (!reply) return done(body?.error ?? FAILED);
      if (reply.status !== "drafted") return done(reply.status === "declined" ? reply.why : SAY[reply.status]);
      if (now.current.text !== typed) return done(TYPED_ON);
      now.current.setText(reply.reply);
      setDraft({ ...reply, typed });
      done(null);
      now.current.focus();
    } catch {
      done(OFFLINE);
    }
  };

  const tooMuch = box.text.trim().length > REPLY_WORDS_MAX;
  // Once they've changed it, only what's still there is to be checked.
  const unsure = draft?.unsure.filter((said) => box.text.includes(said)) ?? [];
  return (
    <div className="mt-2 flex flex-col items-start gap-1.5">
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
        {spector.change && !thread.resolvedAt && !busy ? (
          <Button type="button" size="sm" variant="ghost" title="Opens as a suggestion, for you to read first" onClick={() => setNote(spector.change!(thread))}>
            <PencilLine aria-hidden />
            Make this change
          </Button>
        ) : null}
        {draft?.typed.trim() && !busy ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              box.setText(draft.typed);
              setDraft(null);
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
