"use client";

import { LANGUAGES, languageOf, translatedTitle, type DocTranslating, type Language, type LanguageId, type TranslatedPiece, type TranslatedTerm } from "@spector/core/docs";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Button, Callout, Dialog, Field, Input, Select } from "../ui";

/*
 * Tools > Translate document (Slice 8, Task 41): which language, what the new document is called, and how far it is.
 * The document is translated a part at a time, and the new one is made once every part is done, so stopping leaves
 * nothing behind. What was done is kept while this page is open: Continue goes on from there. The document that's
 * open never changes.
 */

const TITLE_MAX = 200;
const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
const PART_FAILED = "Spector couldn't translate this part.";
// The reply was lost, and the document may be there.
const UNKNOWN: Trouble = { title: "It may be there already", message: "Spector couldn't tell whether the new document was made. Look for it beside this one before you try again." };

/** What's done so far, of one document as it was read, into one language. */
interface Done {
  language: LanguageId;
  revision: number;
  at: number;
  of: number;
  pieces: TranslatedPiece[];
  terms: TranslatedTerm[];
  /** Whether anything in it was in another language. */
  changed: boolean;
  /** Whether a part was left as it is. */
  skipped: boolean;
}
type Trouble = { message: string; title?: string; /** Only this part is in the way: it can stay as it is. */ skip?: true };

interface Reply {
  translating?: DocTranslating;
  of?: number;
  revision?: number;
  id?: string;
  left?: { lines: number; margins: number };
  error?: string;
  again?: true;
}

/** What stayed in its old words. A header or a footer can't be marked, so it's only said here. */
function leftSaid(left: Reply["left"]): string {
  if (!left || !(left.lines + left.margins)) return "";
  const lines = left.lines ? (left.lines === 1 ? "one paragraph" : `${left.lines} paragraphs`) : null;
  const words = [lines, left.margins ? "the header or footer" : null].filter(Boolean).join(" and ");
  return ` ${words[0]!.toUpperCase()}${words.slice(1)} ${left.lines > 1 || (lines && left.margins) ? "are as they were" : "is as it was"} in the original.`;
}

export interface TranslateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  docId: string;
  title: string;
  /** The language it's in, when that isn't English. */
  language: Language | null;
  /** The language it was asked for in, when they said, and which time of asking it is. */
  wanted: LanguageId | null;
  asked: number;
  /** Whether something Spector drafted in it is still to be checked. */
  unchecked: boolean;
  /** Saves what's typed; what's in the way when it can't. */
  settle: () => Promise<string | null>;
  /** The new document is there. */
  onMade: (id: string, said: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function TranslateDialog({ open, onOpenChange, docId, title, language: own, wanted, asked, unchecked, settle, onMade, onCloseAutoFocus }: TranslateDialogProps) {
  const [language, setLanguage] = useState<LanguageId>(wanted ?? (own ? "en" : "es"));
  /** The name as they wrote it; null while it follows the title and the language. */
  const [named, setNamed] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState<"part" | "make" | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  // Asked for again by name, it's in that language: what's done in it stays.
  const [heard, setHeard] = useState(asked);
  if (asked !== heard) {
    setHeard(asked);
    if (wanted && wanted !== language) {
      setLanguage(wanted);
      setNamed(null);
      setDone(null);
      setTrouble(null);
    }
  }
  const running = useRef<AbortController | null>(null);
  const start = useRef<HTMLButtonElement>(null);
  const { name: into, pdf } = languageOf(language)!;
  const called = named ?? translatedTitle(title, { name: into }, TITLE_MAX);
  // Gone with the page: nobody is there for the rest.
  useEffect(() => () => running.current?.abort(), []);

  const pick = (id: string) => {
    setLanguage(id as LanguageId);
    setDone(null);
    setTrouble(null);
  };

  async function ask(body: object, signal: AbortSignal): Promise<Reply> {
    const response = await fetch(`/api/docs/${docId}/translate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    const reply = (await response.json().catch(() => null)) as Reply | null;
    return response.ok && reply ? reply : { error: reply?.error ?? OFFLINE, ...(reply?.again ? { again: true } : {}) };
  }

  /** Goes on from what's done, part by part, then makes the document. `skipping`: the next part stays as it is. */
  async function run(skipping = false) {
    if (busy) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setTrouble(null);
    setBusy("part");
    let so = done;
    let making = false;
    const stop = (why: Trouble | null) => {
      setTrouble(why);
      setBusy(null);
    };
    try {
      // Going on too: what they typed meanwhile makes it another document, and the server says so.
      const unsaved = await settle();
      if (signal.aborted) return stop(null);
      if (unsaved) return stop({ message: unsaved });
      if (so && skipping) {
        so = { ...so, at: so.at + 1, skipped: true };
        setDone(so);
      }
      while (!so || so.at < so.of) {
        const got: Reply = await ask({ step: "part", language, at: so?.at ?? 0, ...(so ? { revision: so.revision, terms: so.terms } : {}) }, signal);
        if (signal.aborted) return stop(null);
        const { translating, of, revision } = got;
        if (got.again) setDone(null);
        if (!translating || of === undefined || revision === undefined) return stop({ message: got.error ?? OFFLINE });
        so ??= { language, revision, at: 0, of, pieces: [], terms: [], changed: false, skipped: false };
        if (translating.status === "unusable" || translating.status === "refused") {
          setDone(so);
          return stop({ message: PART_FAILED, ...(of > 1 ? { skip: true as const } : {}) });
        }
        so = {
          ...so,
          at: so.at + 1,
          ...(translating.status === "translated" ? { pieces: [...so.pieces, ...translating.pieces], terms: translating.terms, changed: true } : {}),
        };
        setDone(so);
      }
      if (!so.changed) {
        setDone(null);
        return stop({ message: so.skipped ? "Nothing was translated, so there's no new document." : `This document reads in ${into} already, so there's nothing to translate.` });
      }
      setBusy("make");
      making = true;
      const made = await ask({ step: "make", language, title: called.trim() || translatedTitle(title, { name: into }, TITLE_MAX), revision: so.revision, pieces: so.pieces }, signal);
      if (made.again) setDone(null);
      if (!made.id) return stop({ message: made.error ?? OFFLINE });
      setBusy(null);
      setDone(null);
      setNamed(null);
onMade(made.id, `Translated into ${into}.${leftSaid(made.left)}`);
    } catch {
      stop(signal.aborted ? null : making ? UNKNOWN : { message: OFFLINE });
    }
  }

  // Making the document isn't stopped halfway: it's a moment, and it would be there without them.
  /** A press that began it and landed twice doesn't stop it. */
  const halt = (event?: MouseEvent) => !(event && event.detail > 1) && busy === "part" && running.current?.abort();
  const close = (next: boolean) => {
    if (next || busy === "make") return;
    halt();
    onOpenChange(false);
  };
  const part = (done?.at ?? 0) + 1;
  const partly = done !== null && !busy;
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title="Translate document"
      description="Spector writes the translation as a new document beside this one. This one doesn't change."
      width={460}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        start.current?.focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      // A click beside it would lose their place while it's working.
      onPointerDownOutside={(event) => busy && event.preventDefault()}
      footer={
        busy ? (
          <Button onClick={halt} disabled={busy === "make"}>
            Stop
          </Button>
        ) : (
          <>
            <Button onClick={() => close(false)}>Cancel</Button>
            {trouble?.skip ? <Button onClick={() => void run(true)}>Leave it as it is</Button> : null}
            <Button ref={start} variant="primary" onClick={() => void run()}>
              {trouble ? "Try again" : partly ? "Continue" : "Translate"}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Language">
          {({ id }) => <Select id={id} value={language} onValueChange={pick} disabled={busy !== null} options={LANGUAGES.filter((l) => l.id !== own?.id).map((l) => ({ value: l.id, label: l.name }))} />}
        </Field>
        <Field label="Name of the new document">
          {({ id }) => <Input id={id} value={called} maxLength={TITLE_MAX} disabled={busy !== null} onChange={(e) => setNamed(e.target.value)} />}
        </Field>
        <p role="status" className="text-sm text-ink-2 empty:hidden">
          {busy === "make" ? "Making the new document…" : busy ? (done ? `Translating part ${part} of ${done.of}…` : "Translating…") : partly && !trouble ? `Stopped. ${done.at} of ${done.of} parts are done.` : null}
        </p>
        {unchecked && !busy ? <p className="text-sm text-ink-2">Something Spector wrote in this document is still to be checked. Check it before you translate it: the translation says the same.</p> : null}
        <div role="alert" className="empty:hidden">
          {trouble ? (
            <Callout tone="warn" title={trouble.title ?? (trouble.skip && done ? `Part ${part} of ${done.of}` : "Not translated yet")}>
              {trouble.message}
            </Callout>
          ) : null}
        </div>
        <p className="text-sm text-muted">
          Have someone who knows both languages read it before anyone relies on it. A court may ask for a certified translation.
          {pdf ? null : ` Spector's PDF download can't show ${into} yet, so download it as Word.`}
        </p>
      </div>
    </Dialog>
  );
}
