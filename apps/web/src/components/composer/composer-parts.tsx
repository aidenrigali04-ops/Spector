"use client";

import { Button, Dialog, DialogClose } from "@/components/ui";
import type { CheckInput } from "@/lib/check-session";
import type { ChatScope } from "@/lib/chat-scope";
import { STOP_DESCRIPTION, STOP_KEEP_LABEL, STOP_LABEL, STOP_ONGOING_LABEL, STOP_TITLE, type ChatAsk } from "@/lib/composer-state";
import type { CaseCheck } from "@/lib/smart/cases";
import type { Example } from "@/lib/smart/examples";
import type { NamedRead } from "@/lib/smart/sent";
import type { SmartServices } from "./smart/services";
import { FileUp, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/*
 * What the two boxes share: the one a visitor checks a brief in (composer.tsx) and the one a member works in
 * (smart/smart-composer.tsx).
 */

export const ACCEPT = ".pdf,.docx,.doc,.txt,image/*";
export const MODE_KEY = "spector:mode";
export const FILE_KINDS_COPY = "PDF, Word, text or a photo, up to 4 MB";

export interface ComposerProps {
  /** Text to start with: the shell's New chat or a module's "start in chat" hands it over. */
  initialText?: string;
  /** Starts a check. Resolves true once the run has started; the composer then clears. */
  onStart: (input: CheckInput) => Promise<boolean>;
  /** A start request is in flight: Send waits. */
  starting: boolean;
  /** A check is running in this session: Esc offers to stop it. */
  running: boolean;
  /** A stop is under way: the stop control reads "Stopping…" and is off until the check ends or the stop fails. */
  stopping?: boolean;
  /** Stop the running check on the server (the session's `stop`); called once when the offer is confirmed. */
  onStop: () => void | Promise<void>;
  /** The viewer may stop the running check (they ran it). False on a colleague's check: no Stop, and Esc offers nothing. Default true. */
  canStop?: boolean;
  /** A new session: show what the box can do under it. */
  firstRun?: boolean;
  /** Chat is on (C4): a typed question is answered. Left out: chat is off and nothing changes. */
  chat?: ComposerChat;
}

export interface ComposerChat {
  /** Sends a question, with what it is about (its client or matter, else unfiled). Resolves true once it is on its way; the input then clears. */
  onAsk: (ask: ChatAsk, scope: ChatScope) => Promise<boolean>;
  /** The names, documents and calendars the box reads with (useSmartServices). Left out: a plain text box, with no chips. */
  smart?: SmartServices;
  /** Citation checking isn't open here yet: its tile says so. */
  checksOff?: boolean;
  /** The check on screen's document, sent with a question when nothing is attached. */
  currentDocument?: { name: string; text: string } | null;
  /** The chat's matter, shown as a chip, with the client it was picked under (null or left out where unknown); `locked` once the chat has a message. */
  matter?: { id: string; name: string; locked: boolean; clientId?: string | null } | null;
  /** The chat's client when no matter is chosen (D1), shown as a chip; ignored beside `matter`. */
  client?: { id: string; name: string; locked: boolean } | null;
  /** The client or matter chip changed (removed): Home keeps it in its address, so a reload or Back keeps it. */
  onScopeChange?: (scope: ChatScope) => void;
  /** A document to start with (handed over from a check, or kept from the chat's last question). */
  initialDocument?: { name: string; text: string } | null;
  /** The chat's stored document after a reload (its name only): a chip that keeps it attached until removed. */
  storedDocument?: { name: string } | null;
  /** The firm's documents the chat's last question read: chips that keep them read until they're removed. */
  initialReads?: readonly NamedRead[];
  /** A document chip was removed: the chat's stored document is cleared on the server. */
  onDocumentRemoved?: () => void;
  /** Filed checks the matter's answers read. */
  filedChecks?: number;
  /**
   * Inside a chat: the status line under the composer says what the next answer reads ("Reads brief.pdf ·
   * Quick") instead of "In context: …". Left out on the first screen. Nothing is added inside the form.
   */
  reads?: boolean;
  /** A signed-in member's chat: the slash menu offers `/remember`, sent as typed (C6). */
  remember?: boolean;
  /**
   * Opens a new agreement, with the client and matter the sentence is about (else the chat's own): "Prepare an
   * engagement letter for…", and `/send-for-signature` in the slash menu. Left out: neither is offered.
   */
  onStartAgreement?: (about?: AgreementAbout) => void | Promise<void>;
  /**
   * A next prompt picked under an answer: sent once per `key`, as if it were typed and sent now, with the
   * attached document, the mode and the matter as they stand; what is typed stays in place. Nothing is sent
   * while a turn is on its way, or when the text isn't a question.
   */
  prompt?: { text: string; key: number } | null;
  /** An answer is being written: the send button becomes a stop button that calls `onStopAnswer`. */
  answering?: boolean;
  onStopAnswer?: () => void;
  /**
   * The @ list offers recent chats too (chat recall), and the ones named go with the question as `recall`.
   * `chatId`: the chat in view, never offered (null before it exists).
   */
  recall?: { chatId: string | null };
  /** The box is the sample firm's, at /try. Left out everywhere a member works. */
  sample?: SampleBox;
}

/**
 * The box in the sample firm (components/try). Nothing typed, chosen or dropped there leaves the visitor's tab, so what
 * the box would have sent somewhere the page answers itself. Other companies' apps aren't spoken of at all.
 */
export interface SampleBox {
  /** Its own sentences to try, in place of ones made from the firm's names. */
  examples: readonly Example[];
  /** A file of the visitor's own, or a long text pasted: by the button, a drop, a paste or the @ list. */
  onOwnFile: () => void;
  /** What is known of a citation as it's typed. */
  cite: (label: string) => CaseCheck;
}

/** Whose agreement to start: a client, one of their matters, and who signs for them; and the words that ask for it. */
export interface AgreementAbout {
  client: { id: string; name: string } | null;
  matter: string | null;
  person: string | null;
  asks: string;
}

/** The whole window takes dropped files. True while some are held over it. */
export function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      latest.current(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return dragging;
}

/** Over the page while a file is held above it. */
export function DropTarget({ title }: { title: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-3 z-[var(--z-toast)] flex items-center justify-center rounded-2xl border-2 border-dashed border-cta bg-paper/90"
    >
      <div className="text-center">
        <FileUp className="mx-auto mb-3 size-8 text-cta-ink" />
        <p className="text-lg font-medium tracking-headline">{title}</p>
        <p className="text-sm text-muted">{FILE_KINDS_COPY}</p>
      </div>
    </div>
  );
}

/** The bar's Stop check, while one runs. */
export function StopCheckButton({ stopping, onPress }: { stopping: boolean; onPress: () => void }) {
  return (
    <Button variant="secondary" size="sm" className="h-9 rounded-full text-sm" disabled={stopping} onClick={onPress}>
      <Square aria-hidden className="size-3.5" />
      {stopping ? STOP_ONGOING_LABEL : STOP_LABEL}
    </Button>
  );
}

/** Asks before a check is stopped. Outside the composer's key handler: Esc inside it must not reopen it. */
export function StopCheckDialog({ open, onOpenChange, onStop, focusInput }: { open: boolean; onOpenChange: (open: boolean) => void; onStop: () => void | Promise<void>; focusInput: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      showClose={false}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        focusInput();
      }}
      title={STOP_TITLE}
      description={STOP_DESCRIPTION}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">{STOP_KEEP_LABEL}</Button>
          </DialogClose>
          <Button
            variant="primary"
            onClick={() => {
              onOpenChange(false);
              void onStop();
            }}
          >
            {STOP_LABEL}
          </Button>
        </>
      }
    />
  );
}
