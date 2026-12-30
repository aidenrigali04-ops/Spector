"use client";

import { WRITE_BLOCKS_MAX, WRITE_CHANGES_MAX, WRITE_DRAFT_MAX, writtenText, type DocWriting, type LibraryClause, type PassageLink, type WrittenBlock } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import type { Brought } from "../ai/bring-in";
import { NotRead } from "../ai/record-links";
import { SpectorMark } from "../brand/logos";
import { Button } from "../ui";
import { Asked, CameFrom, DraftFooter, READS_THE_FILE, RequestField, Which } from "./ask-fields";
import { boxOf, FLOATING, GAP, SpectorCard, useFloatingSpot } from "./spector-card";
import { blanksIn, blockAt, carried, labelsAt, suggestWriting } from "./write-at";

/*
 * Help me write (Slice 8, Task 39): a card at the caret that takes a request in the person's own words, shows what
 * Spector wrote for that place, and changes it as they ask. Only "Suggest it" puts it in the document, as this person's
 * suggestion. A request that's closed is there when it's opened again.
 */

export const HELP_ME_WRITE = "Help me write";
export const REQUEST_LABEL = "What to write";
/** The line a place is in, as far as the place: the card opens under it, from the line's start. */
const lineTo = (editor: Editor, to: number) => {
  const $to = editor.state.doc.resolve(to);
  return { from: $to.parent.isTextblock ? $to.start() : to, to };
};
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const SAYS: Record<Exclude<DocWriting["status"], "written" | "declined" | "too_long">, string> = {
  unusable: "Nothing came back that can be used. Try again, or say it another way.",
  refused: "Spector couldn't write this.",
};

export interface WriteControl {
  /** Opens it at the caret (Insert > Help me write), or with a request made elsewhere, for the place it's for: that one is written at once. */
  open: (asked?: { request: string; picks: readonly Brought[]; at: number }) => void;
  /** Puts it away for another card. What it asks and its drafts are there when it's opened again. */
  putAway: () => void;
  /** Whether it's open with something in it that another request would take the place of. */
  holds: () => boolean;
}

/** Where the text goes, when that isn't as a suggestion in a document (an agreement's draft has its own places, and no suggestions). */
export interface WriteInto {
  /** The text block it goes after, by its place among them, as the server counts them. */
  after: (editor: Editor, at: number) => number | null;
  /** Puts it in. False, and nothing changed, when it can't go there. `request`: what it was first asked for by. */
  putIn: (editor: Editor, writing: Extract<DocWriting, { status: "written" }>, at: number, request?: string) => boolean;
  /** The number each block will have there, and null where it has none. */
  labels: (editor: Editor, at: number, blocks: readonly WrittenBlock[]) => (string | null)[];
}
const IN_A_DOCUMENT: WriteInto = {
  after: (editor, at) => blockAt(editor.state.doc, at),
  putIn: (editor, { blocks }, at) => suggestWriting(editor, blocks, at),
  labels: (editor, at, blocks) => labelsAt(editor.state, at, blocks),
};

/** What the card calls itself and what's being written, and what its button does. */
export interface WriteWords {
  title: string;
  what: string;
  accept?: string;
  goesIn?: string;
  hint: string;
  placeholder: string;
}
const DOCS_WORDS: WriteWords = { title: HELP_ME_WRITE, what: "document", hint: READS_THE_FILE, placeholder: "Say what to write, like “a late fee clause, 5% after ten days”" };

export interface HelpMeWriteProps {
  editor: Editor | null;
  docId: string;
  /** Where it asks, when that isn't the document's own route. */
  url?: string;
  into?: WriteInto;
  words?: WriteWords;
  control: Ref<WriteControl>;
  /** Whether this person is editing now. */
  canWrite: boolean;
  /** No button by a blank line now: a header is being edited, or it's a phone. The menu still works. */
  quiet: boolean;
  /** Asked before a person opens it: false when another of Spector's cards has something in it. Puts away an empty one. */
  clear?: () => boolean;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  onRead: (revision: number) => void;
  /** To a passage of the document the text rests on. */
  onGoTo: (link: PassageLink) => void;
  /** Back to the text, with the keyboard. */
  onReturn: () => void;
}

/** More than can be sent back to be changed: a long clause of the library's. */
const tooLong = (blocks: readonly WrittenBlock[]) => blocks.length > WRITE_BLOCKS_MAX || writtenText(blocks).length > WRITE_DRAFT_MAX;

/** What came back, and what it was asked for. */
type Draft = Extract<DocWriting, { status: "written" }> & { notRead: string[]; ask: Ask };
/** What was asked for: the request, or a change to a draft and the changes made in it before. */
interface Ask {
  request: string;
  picks: readonly Brought[];
  /** One written new, and not the library's, which they've seen. */
  fresh?: true;
  redo?: { draft: WrittenBlock[]; earlier: string[]; change: string; clause?: string };
}

export function HelpMeWrite({ editor, docId, url = `/api/docs/${docId}/write`, into = IN_A_DOCUMENT, words = DOCS_WORDS, control, canWrite, quiet, clear = () => true, settle, onRead, onGoTo, onReturn }: HelpMeWriteProps) {
  const placeGone = `The ${words.what} changed, and the place this was for isn't there any more. Click where it should go, then open ${words.title} again.`;
  const [open, setOpen] = useState(false);
  /** Asking, or reading what came back. */
  const [reading, setReading] = useState(false);
  const [request, setRequest] = useState("");
  const [picks, setPicks] = useState<readonly Brought[]>([]);
  /** Every draft for this request, and the one shown. */
  const [drafts, setDrafts] = useState<readonly Draft[]>([]);
  const [shown, setShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; notRead: readonly string[] } | null>(null);
  /** Where it goes, carried along as the document changes; null once that place is gone. */
  const at = useRef<number | null>(0);
  const running = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editor) return;
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged && at.current !== null) at.current = carried(transaction, at.current);
    };
    editor.on("transaction", follow);
    return () => void editor.off("transaction", follow);
  }, [editor]);
  // Leaving the document stops what's on its way, and it isn't waited for on the way back.
  useEffect(
    () => () => {
      running.current?.abort();
      setBusy(false);
    },
    [],
  );

  const stop = () => {
    running.current?.abort();
    running.current = null;
    setBusy(false);
  };
  const close = () => {
    stop();
    setOpen(false);
    onReturn();
  };

  /** `afresh`: asked for from elsewhere, so it isn't another draft of what's here. */
  const write = async (ask: Ask, afresh = false) => {
    if (!editor || (busy && !afresh) || !ask.request.trim()) return;
    if (at.current === null) return setNote({ text: placeGone, notRead: [] });
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setNote(null);
    const done = (text: string | null, notRead: readonly string[] = []) => {
      if (controller.signal.aborted) return;
      setBusy(false);
      setNote(text === null ? null : { text, notRead });
    };
    try {
      const unsaved = await settle();
      if (controller.signal.aborted) return;
      if (unsaved) return done(unsaved);
      if (at.current === null) return done(placeGone);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: ask.request.trim(), after: into.after(editor, at.current), picks: ask.picks.map(({ kind, id }) => ({ kind, id })), fresh: ask.fresh, redo: ask.redo && { ...ask.redo, draft: ask.redo.draft.map(({ kind, text }) => ({ kind, text })) } }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { writing?: DocWriting; revision?: number; notRead?: string[]; error?: string } | null;
      if (controller.signal.aborted) return;
      if (response.ok && body?.revision) onRead(body.revision);
      const writing = response.ok ? body?.writing : undefined;
      if (!writing) return done(body?.error ?? OFFLINE);
      const notRead = body?.notRead ?? [];
      if (writing.status !== "written") return done(writing.status === "declined" ? writing.why : writing.status === "too_long" ? `This ${words.what} is too long for Spector to read at once.` : SAYS[writing.status], notRead);
      // A new request starts over; the same one again, or a change to it, keeps the drafts before.
      const before = reading && !afresh ? drafts : [];
      setDrafts([...before, { ...writing, notRead, ask }]);
      setShown(before.length);
      setReading(true);
      done(null);
    } catch {
      done(OFFLINE);
    }
  };

  const start = (place = editor?.state.selection.to) => {
    if (!editor || editor.isDestroyed || place === undefined) return;
    at.current = place;
    setNote(null);
    setReading(false);
    setOpen(true);
    // Open already: back to what it asks.
    requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
      field.current?.select();
    });
  };
  useImperativeHandle(control, () => ({
    open: (asked) => {
      if (!asked) {
        if (clear()) start();
        return;
      }
      start(asked.at);
      stop();
      setRequest(asked.request);
      setPicks(asked.picks);
      setDrafts([]);
      void write({ request: asked.request, picks: asked.picks }, true);
    },
    putAway: () => {
      stop();
      setOpen(false);
    },
    holds: () => open && (busy || drafts.length > 0 || request.trim() !== ""),
  }));

  const draft = drafts[shown];
  const accept = () => {
    if (!editor || !draft) return;
    if (at.current === null || !into.putIn(editor, draft, at.current, draft.ask.request.trim())) return setNote({ text: at.current === null ? placeGone : `This can't go in there. Click where it should go, then open ${words.title} again.`, notRead: [] });
    stop();
    setOpen(false);
    setRequest("");
    setPicks([]);
    setDrafts([]);
    onReturn();
  };

  if (!editor) return null;
  if (!open) return quiet || !canWrite ? null : <LineButton editor={editor} title={words.title} onOpen={() => clear() && start()} />;
  const asking = !reading || !draft;
  return (
    <SpectorCard
      title={words.title}
      stage={`${asking ? "ask" : `draft ${shown}`}${busy ? " working" : ""}`}
      working={busy}
      closeLabel="Close"
      aside={asking || drafts.length < 2 ? null : <Which shown={shown} of={drafts.length} disabled={busy} onShow={setShown} />}
      anchor={() => (at.current === null ? null : boxOf(editor, [lineTo(editor, at.current)]))}
      focus={field}
      onClose={close}
      footer={
        asking ? (
          <AskFooter what={words.what} busy={busy} canWrite={canWrite} ready={Boolean(request.trim())} onStop={stop} onWrite={() => void write({ request, picks })} hasDraft={drafts.length > 0} onDraft={() => setReading(true)} />
        ) : (
          <DraftFooter
            key={`${shown} of ${drafts.length}`}
            busy={busy}
            canWrite={canWrite}
            label={words.accept}
            goesIn={words.goesIn}
            what={words.what}
            again={draft.kept ? "Write a new one" : undefined}
            fixed={tooLong(draft.blocks)}
            onSuggest={accept}
            onStop={stop}
            onChange={(change) => {
              const { request: first, picks: brought, redo } = draft.ask;
              void write({ request: first, picks: brought, redo: { draft: draft.blocks, earlier: redo ? [...redo.earlier, redo.change].slice(-WRITE_CHANGES_MAX) : [], change, clause: (draft.kept ?? draft.basedOn)?.id } });
            }}
            onAgain={() => void write(draft.kept ? { ...draft.ask, fresh: true } : draft.ask)}
          />
        )
      }
    >
      {asking ? (
        <RequestField
          field={field}
          label={REQUEST_LABEL}
          placeholder={words.placeholder}
          hint={words.hint}
          request={request}
          onRequest={setRequest}
          picks={picks}
          onPicks={setPicks}
          busy={busy}
          onSend={() => void write({ request, picks })}
        />
      ) : (
        <Written
          key={`${shown} of ${drafts.length}`}
          editor={editor}
          draft={draft}
          number={() => (at.current === null ? [] : into.labels(editor, at.current, draft.blocks))}
          dim={busy}
          onGoTo={onGoTo}
          onAskAgain={() => setReading(false)}
        />
      )}
      {busy ? <p className="mt-2 text-ink-2">{asking ? "Writing…" : "Writing another…"}</p> : null}
      {note ? (
        <div className="mt-2 flex flex-col gap-1">
          <p className="text-ink-2">{note.text}</p>
          <NotRead notRead={note.notRead} />
        </div>
      ) : null}
    </SpectorCard>
  );
}

/* ───────────────────────────── by a blank line ───────────────────────────── */

/** Beside a blank line of the page the caret is on, in the margin. Not in a list or a table: the menu is for those. */
const byBlankLine = (editor: Editor, desk: DOMRect | null) => {
  const { empty, $from } = editor.state.selection;
  if (!empty || $from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size || !editor.isEditable) return null;
  const box = boxOf(editor, [{ from: $from.pos, to: $from.pos }]);
  if (!box || (desk && (box.top < desk.top || box.bottom > desk.bottom))) return null;
  const left = box.left - FLOATING - GAP;
  return left < (desk?.left ?? 0) + GAP ? null : { left, top: (box.top + box.bottom - FLOATING) / 2 };
};

function LineButton({ editor, title, onOpen }: { editor: Editor; title: string; onOpen: () => void }) {
  const { at, root } = useFloatingSpot(editor, byBlankLine);
  if (!at) return null;
  return (
    <button
      ref={root}
      type="button"
      aria-label={title}
      title={title}
      // By keyboard it's Insert > Help me write, and Search the menus.
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onOpen}
      className="fixed z-[var(--z-float)] inline-flex items-center justify-center rounded-full border border-line bg-card transition-colors hover:border-line-strong hover:bg-surface"
      style={{ left: at.left, top: at.top, width: FLOATING, height: FLOATING }}
    >
      <SpectorMark size={16} />
    </button>
  );
}

/* ───────────────────────────── asking ───────────────────────────── */

function AskFooter({ what, busy, canWrite, ready, hasDraft, onStop, onWrite, onDraft }: { what: string; busy: boolean; canWrite: boolean; ready: boolean; hasDraft: boolean; onStop: () => void; onWrite: () => void; onDraft: () => void }) {
  if (busy)
    return (
      <Button size="sm" onClick={onStop}>
        Stop
      </Button>
    );
  return (
    <>
      <Button variant="primary" size="sm" disabled={!ready || !canWrite} onClick={onWrite}>
        Write
      </Button>
      {hasDraft ? (
        <Button size="sm" onClick={onDraft}>
          Back to the draft
        </Button>
      ) : null}
      {canWrite ? null : <span className="min-w-0 flex-1 text-xs text-muted">You can&apos;t edit this {what} right now.</span>}
    </>
  );
}

/* ───────────────────────────── what came back ───────────────────────────── */

/** "Your firm's clause “Keeping your file”", to start a sentence unless `within` one. */
const whose = ({ title, starter }: LibraryClause, within = false) => `${starter ? "Spector's starter" : within ? "your firm's" : "Your firm's"} clause “${title}”`;

function Written({
  editor,
  draft,
  number,
  dim,
  onGoTo,
  onAskAgain,
}: {
  editor: Editor;
  draft: Draft;
  /** The number each block would have where it goes, as the document is now. */
  number: () => (string | null)[];
  dim: boolean;
  onGoTo: (link: PassageLink) => void;
  onAskAgain: () => void;
}) {
  const [labels, setLabels] = useState(number);
  const counted = useRef(number);
  // A clause added above it moves its number on.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const again = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return;
      clearTimeout(timer);
      timer = setTimeout(() => setLabels(counted.current()), 150);
    };
    editor.on("transaction", again);
    return () => {
      clearTimeout(timer);
      editor.off("transaction", again);
    };
  }, [editor]);
  return (
    <div className="flex flex-col gap-3">
      <Asked disabled={dim} onChange={onAskAgain}>
        {draft.ask.request}
      </Asked>
      {/* Only while it is that clause: once it's changed, it's text of its own. */}
      {draft.kept ? <p className="text-ink-2">{whose(draft.kept)}, word for word.</p> : draft.basedOn ? <p className="text-ink-2">Written from {whose(draft.basedOn, true)}.</p> : null}
      <div data-written="" className={clsx("flex flex-col gap-2 rounded-md border border-line bg-paper px-3 py-2.5 leading-[1.6] break-words", dim && "opacity-60")}>
        {draft.blocks.map((block, i) => {
          const words = blanksIn(block.text).map((part, k) =>
            part.blank ? (
              <mark key={k} className="rounded-sm bg-chip-warn px-0.5 text-chip-warn-ink">
                {part.text}
              </mark>
            ) : (
              <span key={k}>{part.text}</span>
            ),
          );
          const lead = block.kind === "bullet" ? "•" : labels[i];
          // Bullets go under the clause before them.
          const under = block.kind === "bullet" && draft.blocks.slice(0, i).findLast((b) => b.kind !== "bullet")?.kind === "numbered";
          return lead ? (
            <p key={i} className={clsx("flex gap-2", block.kind === "heading" ? "font-semibold" : under ? "pl-8" : "pl-2")}>
              <span className="shrink-0 tabular-nums">{lead}</span>
              <span className="min-w-0">{words}</span>
            </p>
          ) : (
            <p key={i} className={clsx(block.kind === "heading" && "font-semibold")}>
              {words}
            </p>
          );
        })}
      </div>
      {draft.cut ? <p className="text-xs text-muted">This is the first {WRITE_BLOCKS_MAX} paragraphs of it. Ask for the rest as a request of its own.</p> : null}
      {draft.needed.length ? <p className="text-xs text-chip-warn-ink">Left blank for you: {draft.needed.join(", ")}</p> : null}
      {draft.leftOut?.length ? <p className="text-xs text-chip-warn-ink">That clause also has: {draft.leftOut.join(", ")}. Add what&apos;s still needed yourself, once this is in.</p> : null}
      {draft.unsure.length ? (
        <p className="text-xs text-chip-warn-ink">
          {draft.kept ? "You asked for this, and the clause doesn't say it" : "Check these. They aren't in what you asked for or in what this is from"}: {draft.unsure.join(", ")}
        </p>
      ) : null}
      <CameFrom from={draft.from} records={draft.records} onGoTo={onGoTo} />
      <NotRead notRead={draft.notRead} />
    </div>
  );
}
