"use client";

import { WRITE_BLOCKS_MAX, WRITE_CHANGES_MAX, WRITE_PICKS_MAX, WRITE_REQUEST_MAX, type DocWriting, type PassageLink, type WrittenBlock } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { BringIn, BroughtIn, type Brought } from "../ai/bring-in";
import { NotRead, RecordLinks } from "../ai/record-links";
import { SpectorMark } from "../brand/logos";
import { Button, FOCUS_RING, IconButton } from "../ui";
import { PassageButton } from "./passage-button";
import { boxOf, FLOATING, GAP, SpectorCard, useFloatingSpot } from "./spector-card";
import { blanksIn, blockAt, carried, labelsAt, suggestWriting } from "./write-at";

/*
 * Help me write (Slice 8, Task 39): a card at the caret that takes a request in the person's own words, shows what
 * Spector wrote for that place, and changes it as they ask. Only "Suggest it" puts it in the document, as this person's
 * suggestion. A request that's closed is there when it's opened again.
 */

export const HELP_ME_WRITE = "Help me write";
export const REQUEST_LABEL = "What to write";
export const CHANGE_LABEL = "What to change";
const SUGGEST_IT = "Suggest it";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const NO_PLACE = "This can't go in there. Click where it should go, then open Help me write again.";
const PLACE_GONE = "The document changed, and the place this was for isn't there any more. Click where it should go, then open Help me write again.";
const SAYS: Record<Exclude<DocWriting["status"], "written" | "declined">, string> = {
  unusable: "Nothing came back that can be used. Try again, or say it another way.",
  too_long: "This document is too long for Spector to read at once.",
  refused: "Spector couldn't write this.",
};

export interface WriteControl {
  /** Opens it at the caret (Insert > Help me write). */
  open: () => void;
}

export interface HelpMeWriteProps {
  editor: Editor | null;
  docId: string;
  control: Ref<WriteControl>;
  /** Whether this person is editing now. */
  canWrite: boolean;
  /** No button by a blank line now: a header is being edited, or it's a phone. The menu still works. */
  quiet: boolean;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  onRead: (revision: number) => void;
  /** To a passage of the document the text rests on. */
  onGoTo: (link: PassageLink) => void;
  /** Back to the text, with the keyboard. */
  onReturn: () => void;
}

/** What came back, and what it was asked for. */
type Draft = Extract<DocWriting, { status: "written" }> & { notRead: string[]; ask: Ask };
/** What was asked for: the request, or a change to a draft and the changes made in it before. */
interface Ask {
  request: string;
  picks: readonly Brought[];
  redo?: { draft: WrittenBlock[]; earlier: string[]; change: string };
}

export function HelpMeWrite({ editor, docId, control, canWrite, quiet, settle, onRead, onGoTo, onReturn }: HelpMeWriteProps) {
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

  const start = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    at.current = editor.state.selection.to;
    setNote(null);
    setReading(false);
    setOpen(true);
    // Open already: back to what it asks.
    requestAnimationFrame(() => {
      field.current?.focus({ preventScroll: true });
      field.current?.select();
    });
  }, [editor]);
  useImperativeHandle(control, () => ({ open: start }), [start]);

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

  const write = async (ask: Ask) => {
    if (!editor || busy || !ask.request.trim()) return;
    if (at.current === null) return setNote({ text: PLACE_GONE, notRead: [] });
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
      if (at.current === null) return done(PLACE_GONE);
      const response = await fetch(`/api/docs/${docId}/write`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ request: ask.request.trim(), after: blockAt(editor.state.doc, at.current), picks: ask.picks.map(({ kind, id }) => ({ kind, id })), redo: ask.redo }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { writing?: DocWriting; revision?: number; notRead?: string[]; error?: string } | null;
      if (controller.signal.aborted) return;
      if (response.ok && body?.revision) onRead(body.revision);
      const writing = response.ok ? body?.writing : undefined;
      if (!writing) return done(body?.error ?? OFFLINE);
      const notRead = body?.notRead ?? [];
      if (writing.status !== "written") return done(writing.status === "declined" ? writing.why : SAYS[writing.status], notRead);
      // A new request starts over; the same one again, or a change to it, keeps the drafts before.
      const before = reading ? drafts : [];
      setDrafts([...before, { ...writing, notRead, ask }]);
      setShown(before.length);
      setReading(true);
      done(null);
    } catch {
      done(OFFLINE);
    }
  };

  const draft = drafts[shown];
  const accept = () => {
    if (!editor || !draft) return;
    if (at.current === null || !suggestWriting(editor, draft.blocks, at.current)) return setNote({ text: at.current === null ? PLACE_GONE : NO_PLACE, notRead: [] });
    stop();
    setOpen(false);
    setRequest("");
    setPicks([]);
    setDrafts([]);
    onReturn();
  };

  if (!editor) return null;
  if (!open) return quiet || !canWrite ? null : <LineButton editor={editor} onOpen={start} />;
  const asking = !reading || !draft;
  return (
    <SpectorCard
      title={HELP_ME_WRITE}
      stage={`${asking ? "ask" : `draft ${shown}`}${busy ? " working" : ""}`}
      working={busy}
      closeLabel="Close"
      aside={asking || drafts.length < 2 ? null : <Which shown={shown} of={drafts.length} disabled={busy} onShow={setShown} />}
      anchor={() => (at.current === null ? null : boxOf(editor, [{ from: at.current, to: at.current }]))}
      focus={field}
      onClose={close}
      footer={
        asking ? (
          <AskFooter busy={busy} canWrite={canWrite} ready={Boolean(request.trim())} onStop={stop} onWrite={() => void write({ request, picks })} hasDraft={drafts.length > 0} onDraft={() => setReading(true)} />
        ) : (
          <DraftFooter
            key={`${shown} of ${drafts.length}`}
            busy={busy}
            canWrite={canWrite}
            onSuggest={accept}
            onStop={stop}
            onChange={(change) => {
              const { request: first, picks: brought, redo } = draft.ask;
              void write({ request: first, picks: brought, redo: { draft: draft.blocks, earlier: redo ? [...redo.earlier, redo.change].slice(-WRITE_CHANGES_MAX) : [], change } });
            }}
            onAgain={() => void write(draft.ask)}
          />
        )
      }
    >
      {asking ? (
        <Request field={field} request={request} onRequest={setRequest} picks={picks} onPicks={setPicks} busy={busy} onWrite={() => void write({ request, picks })} />
      ) : (
        <Written
          key={`${shown} of ${drafts.length}`}
          editor={editor}
          draft={draft}
          number={() => (at.current === null ? [] : labelsAt(editor.state, at.current, draft.blocks))}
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

function LineButton({ editor, onOpen }: { editor: Editor; onOpen: () => void }) {
  const { at, root } = useFloatingSpot(editor, byBlankLine);
  if (!at) return null;
  return (
    <button
      ref={root}
      type="button"
      aria-label={HELP_ME_WRITE}
      title={HELP_ME_WRITE}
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

const FIELD =
  "w-full resize-none rounded-md border border-line-strong bg-paper px-3 text-base leading-[22px] text-ink outline-none placeholder:text-faint [field-sizing:content] focus:border-cta focus:shadow-[0_0_0_3px_var(--focus-halo)] md:text-sm";
/** Enter sends, ⇧Enter is a new line; one that picks a word while writing in another script does neither. */
const sends = (e: KeyboardEvent, send: () => void) => {
  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
  e.preventDefault();
  send();
};

function Request({
  field,
  request,
  onRequest,
  picks,
  onPicks,
  busy,
  onWrite,
}: {
  field: React.RefObject<HTMLTextAreaElement | null>;
  request: string;
  onRequest: (request: string) => void;
  picks: readonly Brought[];
  onPicks: (picks: readonly Brought[]) => void;
  busy: boolean;
  onWrite: () => void;
}) {
  const [picking, setPicking] = useState(false);
  /** Where the @ was typed: what's picked is named there. */
  const typed = useRef<number | null>(null);
  const caret = useRef<number | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={field}
        aria-label={REQUEST_LABEL}
        placeholder="Say what to write, like “a late fee clause, 5% after ten days”"
        value={request}
        rows={3}
        maxLength={WRITE_REQUEST_MAX}
        readOnly={busy}
        onChange={(e) => {
          const { value, selectionStart: end } = e.target;
          const at = end - 1;
          if (value.length === request.length + 1 && value[at] === "@" && !/\S/.test(value[at - 1] ?? "") && picks.length < WRITE_PICKS_MAX) {
            typed.current = at;
            setPicking(true);
          }
          onRequest(value);
        }}
        onKeyDown={(e) => sends(e, onWrite)}
        className={clsx(FIELD, "max-h-48 min-h-[62px] py-2")}
      />
      <div className="flex items-start gap-2">
        <BringIn
          open={picking}
          onOpenChange={(open) => {
            if (open) typed.current = null;
            setPicking(open);
          }}
          picked={picks}
          max={WRITE_PICKS_MAX}
          disabled={busy}
          onPick={(pick) => {
            const at = typed.current;
            onPicks([...picks, pick]);
            if (at !== null && request[at] === "@") {
              onRequest(`${request.slice(0, at)}${pick.label}${request.slice(at + 1)}`.slice(0, WRITE_REQUEST_MAX));
              caret.current = at + pick.label.length;
            }
            setPicking(false);
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            const end = caret.current;
            caret.current = null;
            field.current?.focus({ preventScroll: true });
            if (end !== null) field.current?.setSelectionRange(end, end);
          }}
        />
        <div className="min-w-0 flex-1 self-center">
          {picks.length ? (
            <BroughtIn picked={picks} onRemove={busy ? undefined : (id) => onPicks(picks.filter((p) => p.id !== id))} />
          ) : (
            <p className="text-xs text-muted">Spector reads this document and its client&apos;s file. Bring in another with @.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function AskFooter({ busy, canWrite, ready, hasDraft, onStop, onWrite, onDraft }: { busy: boolean; canWrite: boolean; ready: boolean; hasDraft: boolean; onStop: () => void; onWrite: () => void; onDraft: () => void }) {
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
      {canWrite ? null : <span className="min-w-0 flex-1 text-xs text-muted">You can&apos;t edit this document right now.</span>}
    </>
  );
}

/* ───────────────────────────── what came back ───────────────────────────── */

function Which({ shown, of, disabled, onShow }: { shown: number; of: number; disabled: boolean; onShow: (index: number) => void }) {
  return (
    <span className="flex items-center text-xs text-muted">
      <IconButton label="The draft before" size="sm" disabled={disabled || shown === 0} onClick={() => onShow(shown - 1)}>
        <ChevronLeft aria-hidden />
      </IconButton>
      <span className="tabular-nums">
        {shown + 1} of {of}
      </span>
      <IconButton label="The next draft" size="sm" disabled={disabled || shown === of - 1} onClick={() => onShow(shown + 1)}>
        <ChevronRight aria-hidden />
      </IconButton>
    </span>
  );
}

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
      <p className="flex items-start gap-2 text-xs text-muted">
        <span className="line-clamp-2 min-w-0 flex-1 break-words">{draft.ask.request}</span>
        <button type="button" disabled={dim} onClick={onAskAgain} className={clsx("shrink-0 rounded-sm text-cta-ink underline-offset-2 hover:underline disabled:text-faint", FOCUS_RING)}>
          Change the request
        </button>
      </p>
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
      {draft.unsure.length ? <p className="text-xs text-chip-warn-ink">Check these. They aren&apos;t in what you asked for or in what this is from: {draft.unsure.join(", ")}</p> : null}
      {draft.from.length || draft.records.length ? (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          From
          {draft.from.map((link) => (
            <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
          ))}
          <RecordLinks records={draft.records} />
        </p>
      ) : null}
      <NotRead notRead={draft.notRead} />
    </div>
  );
}

function DraftFooter({ busy, canWrite, onSuggest, onStop, onChange, onAgain }: { busy: boolean; canWrite: boolean; onSuggest: () => void; onStop: () => void; onChange: (change: string) => void; onAgain: () => void }) {
  const [change, setChange] = useState("");
  if (busy)
    return (
      <Button size="sm" onClick={onStop}>
        Stop
      </Button>
    );
  const send = () => {
    if (change.trim()) onChange(change.trim());
  };
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
      <form
        className="flex items-end gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <textarea
          aria-label={CHANGE_LABEL}
          placeholder="Say what to change, like “add a grace period”"
          value={change}
          rows={1}
          maxLength={WRITE_REQUEST_MAX}
          onChange={(e) => setChange(e.target.value)}
          onKeyDown={(e) => sends(e, send)}
          className={clsx(FIELD, "max-h-24 flex-1 py-1.5")}
        />
        <Button type="submit" aria-label="Send" title="Send" size="icon" className="mb-0.5" disabled={!change.trim() || !canWrite}>
          <ArrowUp aria-hidden />
        </Button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={!canWrite} onClick={onSuggest}>
          {SUGGEST_IT}
        </Button>
        <Button size="sm" disabled={!canWrite} onClick={() => onChange("Make it shorter.")}>
          Shorter
        </Button>
        <Button size="sm" disabled={!canWrite} onClick={() => onChange("Make it more formal.")}>
          More formal
        </Button>
        <Button size="sm" disabled={!canWrite} onClick={onAgain}>
          Try again
        </Button>
      </div>
      <p className="text-xs text-muted">{canWrite ? "Goes in as your suggestion, to accept or reject." : "You can't edit this document right now."}</p>
    </div>
  );
}
