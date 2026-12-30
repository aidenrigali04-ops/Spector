"use client";

import { passagesOf, REWRITE_STYLES, rewriteParts, shortcut, WRITE_CHANGES_MAX, type DocJSON, type DocRewrite, type Kept, type PassageLink, type RewriteStyle, type RewrittenPiece } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { clsx } from "clsx";
import { MessageCircleQuestion, PencilLine, Sparkles } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { Brought } from "../ai/bring-in";
import { NotRead } from "../ai/record-links";
import { SpectorMark } from "../brand/logos";
import { Button, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui";
import { Asked, CameFrom, CHANGE_LABEL, DraftFooter, READS_THE_FILE, RequestField, Which } from "./ask-fields";
import type { SuggestionAuthor } from "./extensions/suggestions";
import { holdWords, spotsOf, suggestRewrite, targetsAt, type Spot } from "./rewrite-selection";
import { boxOf, FLOATING, GAP, SpectorCard, useFloatingSpot } from "./spector-card";
import { carriedSpots } from "./write-at";

/*
 * Spector on what's selected (Slice 8, Task 37): a button by the end of the selection, its menu, and the card a rewrite
 * comes back in. It's rewritten in one of the menu's ways or as they ask in their own words, and changed again as they
 * ask (Task 39). The card shows what would change; only "Suggest it" changes the text, as this person's suggestion.
 */

export const SELECTION_LABEL = "Spector, on what's selected";
/** The card a change in their own words is asked for in. */
export const OWN_WORDS = "Change what's selected";
/** The same, for passages Spector found when the change was asked for beside the document. */
export const FOUND_WORDS = "Change the document";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
/** Beside the end of what's selected, or over it where there's no room under. */
const bySelection = (editor: Editor, desk: DOMRect | null) => {
  const spots = spotsOf(editor.state);
  const box = holdWords(editor.state.doc, spots) ? boxOf(editor, spots) : null;
  if (!box || (desk && (box.bottom < desk.top || box.bottom > desk.bottom))) return null;
  const below = box.bottom + GAP;
  return {
    left: Math.min(box.end + GAP, (desk?.right ?? window.innerWidth) - FLOATING - 20),
    top: below + FLOATING > (desk?.bottom ?? window.innerHeight) ? box.top - FLOATING - GAP : below,
  };
};
const MOVED = "The text changed since Spector read it, so this can't go in. Try again for one that fits.";
const SAYS: Record<Exclude<DocRewrite["status"], "rewritten" | "declined">, string> = {
  unchanged: "It already reads that way. There's nothing to change.",
  unusable: "The rewrite lost a name, a field or a footnote from your text, so it isn't shown.",
  refused: "Spector couldn't rewrite this.",
};

export const rewriteLabel = (style: RewriteStyle) => shortcut(`rewrite.${style}`).label;

export interface SelectionControl {
  /** Rewrites what's selected (Tools > Rewrite what's selected): in one of the menu's ways, or with null in their own words. */
  rewrite: (style: RewriteStyle | null) => void;
  /** Makes a change asked for beside the document, at once, to these places. `found`: Spector found them, and nobody selected them. */
  change: (asked: { request: string; picks: readonly Brought[]; spots: readonly Spot[]; found: boolean }) => void;
  /** Puts the card away for another one. */
  putAway: () => void;
  /** Whether the card is open with something in it that would be lost. */
  holds: () => boolean;
}

export interface SelectionSpectorProps {
  editor: Editor | null;
  docId: string;
  control: Ref<SelectionControl>;
  /** Where it's asked for, when that isn't this document's own rewrite: an agreement has its own (/api/agreements/[id]/reword). */
  url?: string;
  /** How it goes into the text, when that isn't as this person's suggestion. False when the text isn't what was read any more. `request`: what it was first asked for by, in their own words. */
  putIn?: (editor: Editor, pieces: readonly RewrittenPiece[], spots: readonly Spot[], request: string) => boolean;
  /** What the button that puts it in says; "Suggest it" on its own. */
  acceptLabel?: string;
  /** What the button does, said under it, when it isn't a suggestion to accept or reject. */
  goesIn?: string;
  /** What's being written, and what Spector reads for a change in their own words, said under the box. */
  what?: string;
  hint?: string;
  /** Whether a rewrite may be asked for, and put in: the switch, and this person editing now. */
  canRewrite: boolean;
  /** Explain and Ask about this, answered beside the page; null where that's off. */
  onAsk: ((how: "explain" | "ask") => void) | null;
  /** Hands Help me write a request for new text after what's selected; null where that's off. */
  onWrite: ((asked: { request: string; picks: readonly Brought[]; at: number }) => void) | null;
  /** No button now: a header is being edited, or it's a phone. The menus still work. */
  quiet: boolean;
  /** Asked before a person opens it: false when another of Spector's cards has something in it. Puts away an empty one. */
  clear?: () => boolean;
  author: SuggestionAuthor;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  onRead: (revision: number) => void;
  /** To a passage of the document a change rests on. */
  onGoTo: (link: PassageLink) => void;
  /** Back to the text, with the keyboard. */
  onReturn: () => void;
}

/** What was asked for: one of the menu's ways or their own words, then each change to what came back. */
interface Ask {
  style: RewriteStyle | null;
  words: readonly string[];
  picks: readonly Brought[];
  /** Each stretch as it came back last, when that's what is to be changed. */
  draft?: readonly string[];
}
/** `labels`: the number printed beside each paragraph it's from, when more than what's selected may be changed. */
type Rewritten = Extract<DocRewrite, { status: "rewritten" }> & { notRead: readonly string[]; ask: Ask; labels: ReadonlyMap<number, string> };
/** What's said in place of a rewrite. `write`: new text was asked for, which Help me write does. */
interface Note {
  text: string;
  notRead: readonly string[];
  write?: { request: string; picks: readonly Brought[] };
}

/** What it began with: what a draft was made from has changed, so what was asked of the draft can't be. */
const begun = ({ style, words, picks }: Ask): Ask => ({ style, picks, words: style ? [] : words.slice(0, 1) });

export function SelectionSpector({ editor, docId, url = `/api/docs/${docId}/rewrite`, putIn, acceptLabel, goesIn, what = "document", hint = READS_THE_FILE, control, canRewrite, onAsk, onWrite, quiet, clear = () => true, author, settle, onRead, onGoTo, onReturn }: SelectionSpectorProps) {
  /** The open card: the way it rewrites, or null for their own words. `n` counts them. */
  const [card, setCard] = useState<{ style: RewriteStyle | null; found: boolean; n: number } | null>(null);
  const [request, setRequest] = useState("");
  const [picks, setPicks] = useState<readonly Brought[]>([]);
  /** Every rewrite of this selection, and the one shown. */
  const [drafts, setDrafts] = useState<readonly Rewritten[]>([]);
  const [shown, setShown] = useState(0);
  /** In their own words: still saying what to change. */
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  /** Where the rewrite's text is now, carried along as the document changes, and what it read when it was asked about. */
  const spots = useRef<Spot[]>([]);
  const readAs = useRef("");
  const running = useRef<AbortController | null>(null);
  /** The first rewrite is on its way: there's nothing in the card yet. */
  const waiting = useRef(false);
  const cards = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editor) return;
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged) spots.current = carriedSpots(transaction, spots.current);
    };
    editor.on("transaction", follow);
    return () => void editor.off("transaction", follow);
  }, [editor]);
  // Leaving the document stops what's on its way, and it isn't waited for on the way back.
  useEffect(
    () => () => {
      running.current?.abort();
      setBusy(false);
      if (waiting.current) setCard(null);
    },
    [],
  );

  const run = async (ask: Ask, before: readonly Rewritten[], found = card?.found ?? false) => {
    if (!editor || editor.isDestroyed) return;
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setNote(null);
    waiting.current = ask.style !== null && !before.length;
    const done = (next: Note | null) => {
      if (controller.signal.aborted) return;
      waiting.current = false;
      setBusy(false);
      setNote(next);
    };
    const say = (text: string) => done({ text, notRead: [] });
    const picked = targetsAt(editor.state.doc, spots.current);
    if (!picked.length) return say(MOVED);
    const reads = JSON.stringify(picked.map((p) => p.target.text));
    // What's here was made from other words: those that are there now are rewritten from the start.
    const same = !before.length || reads === readAs.current;
    if (!same && ask !== drafts[shown]?.ask) return say(MOVED);
    const [now, kept] = same ? [ask, before] : [begun(ask), []];
    spots.current = picked.map((p) => p.spot);
    const labels = new Map(found ? passagesOf(editor.state.doc.toJSON() as DocJSON).flatMap((p) => (p.label ? [[p.index, p.label]] : [])) : []);
    try {
      const unsaved = await settle();
      if (controller.signal.aborted) return;
      if (unsaved) return say(unsaved);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(now.style ? { style: now.style } : {}),
          ...(now.words.length ? { words: now.words, picks: now.picks.map(({ kind, id }) => ({ kind, id })) } : {}),
          ...(now.draft ? { draft: now.draft } : {}),
          targets: picked.map((p) => p.target),
        }),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as { rewrite?: DocRewrite; revision?: number; notRead?: string[]; error?: string } | null;
      if (controller.signal.aborted) return;
      if (response.ok && body?.revision) onRead(body.revision);
      const rewrite = response.ok ? body?.rewrite : undefined;
      if (!rewrite) return say(body?.error ?? OFFLINE);
      const notRead = body?.notRead ?? [];
      if (rewrite.status === "declined") return done({ text: rewrite.why, notRead, ...(rewrite.write ? { write: { request: now.words.at(-1) ?? "", picks: now.picks } } : {}) });
      if (rewrite.status !== "rewritten") return done({ text: SAYS[rewrite.status], notRead });
      readAs.current = reads;
      setDrafts([...kept, { ...rewrite, notRead, ask: now, labels }]);
      setShown(kept.length);
      setAsking(false);
      done(null);
    } catch {
      say(OFFLINE);
    }
  };

  const open = (style: RewriteStyle | null, asked?: Parameters<SelectionControl["change"]>[0]) => {
    if (!editor || editor.isDestroyed) return;
    running.current?.abort();
    spots.current = targetsAt(editor.state.doc, asked?.spots ?? spotsOf(editor.state)).map((p) => p.spot);
    setCard({ style, found: asked?.found ?? false, n: ++cards.current });
    setDrafts([]);
    setShown(0);
    setBusy(false);
    setNote(null);
    setAsking(style === null);
    if (asked) {
      setRequest(asked.request);
      setPicks(asked.picks);
      void run({ style: null, words: [asked.request], picks: asked.picks }, [], asked.found);
    } else if (style) void run({ style, words: [], picks: [] }, [], false);
    // What was typed before is there, to send or to type over.
    else requestAnimationFrame(() => field.current?.select());
  };
  const stop = () => {
    running.current?.abort();
    waiting.current = false;
    setBusy(false);
  };
  useImperativeHandle(control, () => ({
    rewrite: (style) => void (clear() && open(style)),
    change: (asked) => open(null, asked),
    putAway: () => {
      stop();
      setCard(null);
    },
    holds: () => card !== null && (busy || drafts.length > 0 || (asking && request.trim() !== "")),
  }));
  const close = () => {
    stop();
    setCard(null);
    onReturn();
  };
  const draft = drafts[shown];
  const accept = () => {
    if (!editor || !draft) return;
    if (!(putIn ? putIn(editor, draft.pieces, spots.current, draft.ask.words[0]?.trim() ?? "") : suggestRewrite(editor, draft.pieces, spots.current, author))) return setNote({ text: MOVED, notRead: [] });
    setRequest("");
    setPicks([]);
    close();
  };
  const send = () => void (request.trim() && !busy && run({ style: null, words: [request.trim()], picks }, []));
  const handOver = (wanted: NonNullable<Note["write"]>) => {
    const at = spots.current.at(-1)?.to;
    if (!onWrite || at === undefined) return;
    stop();
    setCard(null);
    setRequest("");
    setPicks([]);
    onWrite({ ...wanted, at });
  };

  if (!editor) return null;
  if (!card) return quiet || (!canRewrite && !onAsk) ? null : <SelectionButton editor={editor} canRewrite={canRewrite} onRewrite={(style) => clear() && open(style)} onAsk={onAsk} onReturn={onReturn} />;
  const reading = !asking && draft;
  const stopper = (
    <Button size="sm" onClick={reading || asking ? stop : close}>
      Stop
    </Button>
  );
  return (
    <SpectorCard
      key={card.n}
      title={card.style ? rewriteLabel(card.style) : card.found ? FOUND_WORDS.replace("document", what) : OWN_WORDS}
      stage={`${asking ? "ask" : reading ? `draft ${shown}` : note ? "note" : ""}${busy ? " working" : ""}`}
      working={busy}
      closeLabel={reading ? "Discard" : "Close"}
      aside={reading && drafts.length > 1 ? <Which shown={shown} of={drafts.length} disabled={busy} onShow={setShown} /> : null}
      // The first of what was found: the rest may be pages away.
      anchor={() => boxOf(editor, card.found ? spots.current.slice(0, 1) : spots.current)}
      focus={field}
      onClose={close}
      footer={
        reading ? (
          <DraftFooter
            key={`${shown} of ${drafts.length}`}
            busy={busy}
            canWrite={canRewrite}
            label={acceptLabel}
            goesIn={goesIn}
            what={what}
            onSuggest={accept}
            onStop={stop}
            onChange={(change) => {
              const { style, words, picks: brought } = draft.ask;
              void run({ style, words: [...words, change].slice(-WRITE_CHANGES_MAX), picks: brought, draft: draft.pieces.map((p) => p.after) }, drafts);
            }}
            onAgain={() => void run(draft.ask, drafts)}
          />
        ) : busy ? (
          stopper
        ) : asking ? (
          <>
            <Button variant="primary" size="sm" disabled={!request.trim() || !canRewrite} onClick={send}>
              Change it
            </Button>
            {drafts.length ? (
              <Button size="sm" onClick={() => setAsking(false)}>
                Back to the draft
              </Button>
            ) : null}
            {canRewrite ? null : <span className="min-w-0 flex-1 text-xs text-muted">You can&apos;t edit this {what} right now.</span>}
          </>
        ) : (
          <Button size="sm" disabled={!canRewrite} onClick={() => void run({ style: card.style, words: [], picks: [] }, [])}>
            Try again
          </Button>
        )
      }
    >
      {asking ? (
        <RequestField
          field={field}
          label={CHANGE_LABEL}
          placeholder="Say what to change, like “make it 30 days, and only for our client”"
          hint={hint}
          request={request}
          onRequest={setRequest}
          picks={picks}
          onPicks={setPicks}
          busy={busy}
          onSend={send}
        />
      ) : reading ? (
        <div className={clsx("flex flex-col gap-3", busy && "opacity-60")}>
          {card.style ? null : (
            <Asked disabled={busy} onChange={() => setAsking(true)}>
              {draft.ask.words[0]}
            </Asked>
          )}
          <Changes draft={draft} onGoTo={onGoTo} />
        </div>
      ) : null}
      {busy ? <p className={clsx("text-ink-2", (asking || reading) && "mt-2")}>{asking ? "Changing it…" : reading ? "Changing it again…" : "Rewriting…"}</p> : null}
      {note ? (
        <div className={clsx("flex flex-col items-start gap-2", (asking || reading) && "mt-2")}>
          <p className="text-ink-2">{note.text}</p>
          <NotRead notRead={note.notRead} />
          {note.write && onWrite ? (
            <>
              <Button size="sm" onClick={() => handOver(note.write!)}>
                Write it after this
              </Button>
              {drafts.length ? <p className="text-xs text-muted">It takes the place of the draft here.</p> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </SpectorCard>
  );
}

/* ───────────────────────────── the button ───────────────────────────── */

/** By the end of what's selected, once the mouse is up; gone while it's off the screen, or the keyboard is elsewhere. */
function SelectionButton({
  editor,
  canRewrite,
  onRewrite,
  onAsk,
  onReturn,
}: {
  editor: Editor;
  canRewrite: boolean;
  onRewrite: (style: RewriteStyle | null) => void;
  onAsk: ((how: "explain" | "ask") => void) | null;
  onReturn: () => void;
}) {
  const [open, setOpen] = useState(false);
  /** A menu item was picked: what it opened has the keyboard. */
  const picked = useRef(false);
  const { at, root } = useFloatingSpot(editor, bySelection);

  // Kept where it was while its menu has the keyboard.
  const [held, setHeld] = useState(at);
  if (at && at !== held) setHeld(at);
  const spot = at ?? (open ? held : null);
  if (!spot) return null;
  const pick = (run: () => void) => () => {
    picked.current = true;
    run();
  };
  return (
    <Menu
      open={open}
      onOpenChange={(next) => {
        // Not as it closes: picking an item closes it, and what was picked has the keyboard then.
        if (next) picked.current = false;
        setOpen(next);
      }}
      modal={false}
    >
      <MenuTrigger asChild>
        <button
          ref={root}
          type="button"
          aria-label={SELECTION_LABEL}
          title={SELECTION_LABEL}
          // By keyboard it's Tools > Rewrite what's selected, and Search the menus.
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-[var(--z-float)] inline-flex items-center justify-center rounded-full border border-line-strong bg-card shadow-modal transition-colors hover:bg-surface data-[state=open]:bg-surface"
          style={{ left: spot.left, top: spot.top, width: FLOATING, height: FLOATING }}
        >
          <SpectorMark size={16} />
        </button>
      </MenuTrigger>
      <MenuContent
        align="start"
        className="min-w-56"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (!picked.current) onReturn();
        }}
      >
        {canRewrite ? (
          <>
            <MenuItem onSelect={pick(() => onRewrite(null))}>
              <PencilLine aria-hidden />
              {shortcut("rewrite.words").label}
            </MenuItem>
            <MenuLabel>Rewrite</MenuLabel>
            {REWRITE_STYLES.map((style) => (
              <MenuItem key={style} onSelect={pick(() => onRewrite(style))}>
                {rewriteLabel(style)}
              </MenuItem>
            ))}
          </>
        ) : null}
        {canRewrite && onAsk ? <MenuSeparator /> : null}
        {onAsk ? (
          <>
            <MenuItem onSelect={pick(() => onAsk("explain"))}>
              <Sparkles aria-hidden />
              Explain
            </MenuItem>
            <MenuItem onSelect={pick(() => onAsk("ask"))}>
              <MessageCircleQuestion aria-hidden />
              Ask about this
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}

/** What a rewrite changes, paragraph by paragraph, and what to check in it. */
function Changes({ draft: { pieces, added, dropped, needed = [], from = [], records = [], notRead, ask, labels }, onGoTo }: { draft: Rewritten; onGoTo: (link: PassageLink) => void }) {
  const changed = pieces.filter((p) => p.before !== p.after);
  const same = pieces.length - changed.length;
  return (
    <div className="flex flex-col gap-3">
      {changed.map((piece) => (
        <p key={piece.index} data-rewrite-piece="" className="leading-[1.6] break-words whitespace-pre-wrap">
          {labels.has(piece.index) ? <span className="mr-1.5 text-muted">{labels.get(piece.index)}</span> : null}
          {rewriteParts(piece.before, piece.after).map((part, i) =>
            part.kind === "same" ? (
              <span key={i}>{withKept(part.text, piece.kept)}</span>
            ) : part.kind === "added" ? (
              <ins key={i} className="bg-ok-soft text-ok underline decoration-ok-mark [del+&]:ml-0.5">
                {part.text}
              </ins>
            ) : (
              <del key={i} className="bg-danger-soft text-danger line-through">
                {part.text}
              </del>
            ),
          )}
        </p>
      ))}
      {same ? <p className="text-xs text-muted">{same === 1 ? "One paragraph stays" : `${same} paragraphs stay`} as {same === 1 ? "it is" : "they are"}.</p> : null}
      {needed.length ? <p className="text-xs text-chip-warn-ink">Left blank for you: {needed.join(", ")}</p> : null}
      {added.length ? (
        <p className="text-xs text-chip-warn-ink">
          {ask.words.length ? "Check these. They aren't in your text, in what you asked for or in what this is from" : "Not in your text before"}: {added.join(", ")}
        </p>
      ) : null}
      {dropped.length ? <p className="text-xs text-chip-warn-ink">Left out: {dropped.join(", ")}</p> : null}
      <CameFrom from={from} records={records} onGoTo={onGoTo} />
      <NotRead notRead={notRead} />
    </div>
  );
}

/** Text with the chips, fields and footnotes it keeps drawn as what they read as. */
function withKept(text: string, kept: readonly Kept[]): ReactNode[] {
  const reads = new Map(kept.map((k) => [k.mark, k.reads]));
  return [...text].map((ch, i) =>
    reads.has(ch) ? (
      <span key={i} className="rounded-sm bg-surface px-1 text-ink-2">
        {reads.get(ch) === "a line break" ? "↵" : reads.get(ch)}
      </span>
    ) : (
      ch
    ),
  );
}
