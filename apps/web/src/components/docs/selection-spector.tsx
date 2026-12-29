"use client";

import { REWRITE_STYLES, rewriteParts, shortcut, type DocRewrite, type Kept, type RewriteStyle, type RewrittenPiece } from "@spector/core/docs";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import { MessageCircleQuestion, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { SpectorMark, WorkingMark } from "../brand/logos";
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "../ui";
import type { SuggestionAuthor } from "./extensions/suggestions";
import { holdWords, spotsOf, suggestRewrite, targetsAt, type Spot } from "./rewrite-selection";

/*
 * Spector on what's selected (Slice 8, Task 37): a button by the end of the selection, its menu, and the card a rewrite
 * comes back in. The card shows what would change; only "Suggest it" changes the text, as this person's suggestion.
 */

export const SELECTION_LABEL = "Spector, on what's selected";
export const SUGGEST_IT = "Suggest it";
const OFFLINE = "Spector couldn't be reached. Check your connection and try again.";
const MOVED = "The text changed since Spector read it, so this can't go in. Try again for one that fits.";
const SAYS: Record<Exclude<DocRewrite["status"], "rewritten" | "declined">, string> = {
  unchanged: "It already reads that way. There's nothing to change.",
  unusable: "The rewrite lost a name, a field or a footnote from your text, so it isn't shown.",
  refused: "Spector couldn't rewrite this.",
};

export const rewriteLabel = (style: RewriteStyle) => shortcut(`rewrite.${style}`).label;

export interface SelectionControl {
  /** Rewrites what's selected (Tools > Rewrite what's selected). */
  rewrite: (style: RewriteStyle) => void;
}

export interface SelectionSpectorProps {
  editor: Editor | null;
  docId: string;
  control: Ref<SelectionControl>;
  /** Whether a rewrite may be asked for, and put in: the switch, and this person editing now. */
  canRewrite: boolean;
  /** Explain and Ask about this, answered beside the page; null where that's off. */
  onAsk: ((how: "explain" | "ask") => void) | null;
  /** No button now: a header is being edited, or it's a phone. The menus still work. */
  quiet: boolean;
  author: SuggestionAuthor;
  /** Saves what's typed, since Spector reads the last save. What to say when it couldn't be, else null. */
  settle: () => Promise<string | null>;
  onRead: (revision: number) => void;
  /** Back to the text, with the keyboard. */
  onReturn: () => void;
}

type Result = { status: "working" } | { status: "failed"; message: string } | DocRewrite;
interface Card {
  style: RewriteStyle;
  result: Result;
  /** Counts the rewrites asked for: a late answer to an earlier one is dropped. */
  ask: number;
}

export function SelectionSpector({ editor, docId, control, canRewrite, onAsk, quiet, author, settle, onRead, onReturn }: SelectionSpectorProps) {
  const [card, setCard] = useState<Card | null>(null);
  /** Where the rewrite's text is now, carried along as the document changes. */
  const spots = useRef<Spot[]>([]);
  const running = useRef<AbortController | null>(null);
  const asks = useRef(0);

  useEffect(() => {
    if (!editor) return;
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (transaction.docChanged)
        spots.current = spots.current.map((s) => ({ from: transaction.mapping.map(s.from, 1), to: transaction.mapping.map(s.to, -1) }));
    };
    editor.on("transaction", follow);
    return () => void editor.off("transaction", follow);
  }, [editor]);
  // Leaving the document stops what's on its way.
  useEffect(() => () => running.current?.abort(), []);

  const start = useCallback(
    async (style: RewriteStyle, on: readonly Spot[]) => {
      if (!editor || editor.isDestroyed) return;
      running.current?.abort();
      const controller = new AbortController();
      running.current = controller;
      const ask = ++asks.current;
      const say = (result: Result) => setCard((now) => (now && now.ask === ask ? { ...now, result } : now));
      setCard({ style, ask, result: { status: "working" } });
      const picked = targetsAt(editor.state.doc, on);
      spots.current = picked.map((p) => p.spot);
      if (!picked.length) return say({ status: "failed", message: MOVED });
      try {
        const unsaved = await settle();
        if (controller.signal.aborted) return;
        if (unsaved) return say({ status: "failed", message: unsaved });
        const response = await fetch(`/api/docs/${docId}/rewrite`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ style, targets: picked.map((p) => p.target) }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as { rewrite?: DocRewrite; revision?: number; error?: string } | null;
        if (controller.signal.aborted) return;
        if (response.ok && body?.revision) onRead(body.revision);
        say(response.ok && body?.rewrite ? body.rewrite : { status: "failed", message: body?.error ?? OFFLINE });
      } catch {
        if (!controller.signal.aborted) say({ status: "failed", message: OFFLINE });
      }
    },
    [editor, docId, settle, onRead],
  );

  useImperativeHandle(control, () => ({ rewrite: (style) => void (editor && start(style, spotsOf(editor.state))) }), [editor, start]);

  const close = () => {
    running.current?.abort();
    setCard(null);
    onReturn();
  };
  const accept = (pieces: readonly RewrittenPiece[]) => {
    if (!editor || !card) return;
    if (suggestRewrite(editor, pieces, spots.current, author)) return close();
    setCard({ ...card, result: { status: "failed", message: MOVED } });
  };

  if (!editor) return null;
  return (
    <>
      {quiet || card || (!canRewrite && !onAsk) ? null : (
        <SelectionButton editor={editor} canRewrite={canRewrite} onRewrite={(style) => void start(style, spotsOf(editor.state))} onAsk={onAsk} onReturn={onReturn} />
      )}
      {card ? (
        <RewriteCard
          key={card.ask}
          card={card}
          anchor={() => boxOf(editor, spots.current)}
          canSuggest={canRewrite}
          onSuggest={accept}
          onAgain={() => void start(card.style, spots.current)}
          onClose={close}
        />
      ) : null}
    </>
  );
}

/* ───────────────────────────── the button ───────────────────────────── */

const BUTTON = 32;
const GAP = 6;

/** Where these places are on the screen: the top of the first line, the bottom of the last, and where that ends. */
function boxOf(editor: Editor, spots: readonly Spot[]): { left: number; top: number; bottom: number; end: number } | null {
  const [first, last] = [spots[0], spots.at(-1)];
  if (!first || !last || editor.isDestroyed) return null;
  try {
    const from = editor.view.coordsAtPos(first.from, 1);
    const to = editor.view.coordsAtPos(last.to, -1);
    return { left: Math.min(from.left, to.left), top: from.top, bottom: to.bottom, end: to.right };
  } catch {
    // Not laid out now.
    return null;
  }
}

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
  onRewrite: (style: RewriteStyle) => void;
  onAsk: ((how: "explain" | "ask") => void) | null;
  onReturn: () => void;
}) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLButtonElement>(null);
  /** A menu item was picked: what it opened has the keyboard. */
  const picked = useRef(false);

  useEffect(() => {
    let frame = 0;
    let pressed = false;
    const place = () => {
      if (editor.isDestroyed) return;
      const spots = spotsOf(editor.state);
      const here = editor.isFocused || root.current === document.activeElement;
      const box = !pressed && here && holdWords(editor.state.doc, spots) ? boxOf(editor, spots) : null;
      const desk = editor.view.dom.closest("[data-doc-desk]")?.getBoundingClientRect();
      if (!box || (desk && (box.bottom < desk.top || box.bottom > desk.bottom))) return setAt(null);
      const edge = desk?.right ?? window.innerWidth;
      const left = Math.round(Math.min(box.end + GAP, edge - BUTTON - 20));
      const below = Math.round(box.bottom + GAP);
      const top = below + BUTTON > (desk?.bottom ?? window.innerHeight) ? Math.round(box.top - BUTTON - GAP) : below;
      setAt((was) => (was && was.left === left && was.top === top ? was : { left, top }));
    };
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const down = (e: Event) => {
      if (root.current?.contains(e.target as Node)) return;
      pressed = true;
      later();
    };
    const up = () => {
      pressed = false;
      later();
    };
    later();
    editor.on("selectionUpdate", later);
    editor.on("update", later);
    editor.on("focus", later);
    editor.on("blur", later);
    window.addEventListener("scroll", later, true);
    window.addEventListener("resize", later);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("selectionUpdate", later);
      editor.off("update", later);
      editor.off("focus", later);
      editor.off("blur", later);
      window.removeEventListener("scroll", later, true);
      window.removeEventListener("resize", later);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [editor]);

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
          style={{ left: spot.left, top: spot.top, width: BUTTON, height: BUTTON }}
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

/* ───────────────────────────── the card ───────────────────────────── */

const CARD_WIDTH = 440;
const EDGE = 12;
/** Less room than this under the text, and more above it: the card goes above. */
const ROOM = 300;

function RewriteCard({
  card: { style, result },
  anchor,
  canSuggest,
  onSuggest,
  onAgain,
  onClose,
}: {
  card: Card;
  anchor: () => ReturnType<typeof boxOf>;
  canSuggest: boolean;
  onSuggest: (pieces: readonly RewrittenPiece[]) => void;
  onAgain: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  const [place, setPlace] = useState<React.CSSProperties>({ visibility: "hidden" });
  const find = useRef(anchor);
  // It opens by the text and stays there, so the document can be read around it.
  useLayoutEffect(() => {
    const put = () => {
      const at = find.current();
      const { innerWidth: w, innerHeight: h } = window;
      const width = Math.min(CARD_WIDTH, w - 2 * EDGE);
      const left = Math.max(EDGE, Math.min(at?.left ?? (w - width) / 2, w - width - EDGE));
      const under = Math.max(EDGE, Math.min((at?.bottom ?? h / 3) + 8, h - EDGE));
      const over = Math.max(0, Math.min(at?.top ?? 0, h) - 8);
      if (h - under < ROOM && over > h - under) setPlace({ left, width, bottom: h - over, maxHeight: over - EDGE });
      else setPlace({ left, width, top: Math.min(under, h - ROOM), maxHeight: h - Math.min(under, h - ROOM) - EDGE });
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, []);
  // After the menu it was picked from has let the keyboard go.
  useEffect(() => {
    const frame = requestAnimationFrame(() => box.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, []);
  // A button that goes with the answer leaves the keyboard on the card.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  }, [result.status]);

  const again = (
    <Button size="sm" onClick={onAgain}>
      Try again
    </Button>
  );
  return (
    <div
      ref={box}
      role="dialog"
      aria-labelledby={heading}
      tabIndex={-1}
      data-rewrite-card=""
      style={place}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      className="fixed z-[var(--z-float)] flex flex-col rounded-lg border border-line-strong bg-card text-sm text-ink shadow-modal outline-none"
    >
      <header className="flex items-center gap-2 py-2 pr-2 pl-4">
        {result.status === "working" ? <WorkingMark size={16} /> : <SpectorMark size={16} />}
        <h2 id={heading} className="min-w-0 flex-1 truncate font-semibold">
          {rewriteLabel(style)}
        </h2>
        <IconButton label={result.status === "rewritten" ? "Discard" : "Close"} shortcut="Esc" size="sm" onClick={onClose}>
          <X aria-hidden />
        </IconButton>
      </header>
      <div className="scroll-quiet min-h-0 overflow-y-auto px-4 pb-3" aria-live="polite" aria-busy={result.status === "working"}>
        {result.status === "rewritten" ? (
          <Changes pieces={result.pieces} added={result.added} dropped={result.dropped} />
        ) : (
          <p className="text-ink-2">
            {result.status === "working" ? "Rewriting…" : result.status === "failed" ? result.message : result.status === "declined" ? result.why : SAYS[result.status]}
          </p>
        )}
      </div>
      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
        {result.status === "rewritten" ? (
          <>
            <Button variant="primary" size="sm" disabled={!canSuggest} onClick={() => onSuggest(result.pieces)}>
              {SUGGEST_IT}
            </Button>
            {again}
            <span className="min-w-0 flex-1 text-xs text-muted">{canSuggest ? "Goes in as your suggestion, to accept or reject." : "You can't edit this document right now."}</span>
          </>
        ) : result.status === "working" ? (
          <Button size="sm" onClick={onClose}>
            Stop
          </Button>
        ) : (
          again
        )}
      </footer>
    </div>
  );
}

/** What a rewrite changes, paragraph by paragraph, and what to check in it. */
function Changes({ pieces, added, dropped }: { pieces: readonly RewrittenPiece[]; added: readonly string[]; dropped: readonly string[] }) {
  const changed = pieces.filter((p) => p.before !== p.after);
  const same = pieces.length - changed.length;
  return (
    <div className="flex flex-col gap-3">
      {changed.map((piece) => (
        <p key={piece.index} data-rewrite-piece="" className="leading-[1.6] break-words whitespace-pre-wrap">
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
      {added.length ? <p className="text-xs text-chip-warn-ink">Not in your text before: {added.join(", ")}</p> : null}
      {dropped.length ? <p className="text-xs text-chip-warn-ink">Left out: {dropped.join(", ")}</p> : null}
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
