"use client";

import { TABLE_FILL_DOCUMENTS_MAX, typedMark } from "@spector/core";
import { Square, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { acceptReviewSuggestion, dismissReviewSuggestion } from "@/app/(paper)/(app)/review-tables/actions";
import { LEFT_OUT_COPY, newPress, notFoundSaid, pressFill, pressSaid, suggestionNotes, type DocumentAsk, type FillPress, type LeftOut, type OpenCells } from "@/lib/review-fill";
import { formatAnswer, sourceHref } from "@/lib/review-tables";
import type { ReviewCell, ReviewDocument, ReviewQuestion } from "@/server/review-tables/queries";
import type { ReviewSuggestion } from "@/server/review-tables/suggestions";
import { SpectorMark } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { Button, FOCUS_RING, IconButton, Spinner } from "../ui";

/*
 * Fill with Spector in a review table: a press on a question, a document or the whole table reads what has no answer yet, and each cell
 * shows what was found beside its passage, to accept, change or dismiss. Nothing here is an answer until somebody
 * accepts it.
 */

export const cellKey = (rowId: string, columnId: string) => `${rowId}:${columnId}`;

interface Pressed {
  /** What was asked for: a question, a document, or every empty cell. */
  title: string;
  running: boolean;
  state: FillPress;
  /** What's still to ask after these. */
  rest: DocumentAsk[];
}

export interface TableFill {
  suggestionAt: (key: string) => ReviewSuggestion | null;
  leftAt: (key: string) => LeftOut | null;
  readingAt: (key: string) => boolean;
  pressed: Pressed | null;
  /** Asks for these, up to twenty documents at a press. */
  ask: (title: string, open: OpenCells) => void;
  /** Reads one document for one cell, whatever came of it before. */
  askCell: (rowId: string, question: ReviewQuestion) => void;
  stop: () => void;
  close: () => void;
  /** What a cell's suggestion is now: null once it's an answer. */
  settle: (key: string, suggestion: ReviewSuggestion | null) => void;
}

/** What's been asked of a table on this page, over the suggestions it was loaded with; null when it isn't on here. */
export function useTableFill(tableId: string, loaded: readonly ReviewSuggestion[] | null): TableFill | null {
  const router = useRouter();
  const { notify } = useShell();
  const was = useMemo(() => new Map((loaded ?? []).map((s) => [cellKey(s.rowId, s.columnId), s])), [loaded]);
  const [found, setFound] = useState<ReadonlyMap<string, ReviewSuggestion | null>>(() => new Map());
  const [left, setLeft] = useState<ReadonlyMap<string, LeftOut>>(() => new Map());
  const [reading, setReading] = useState<ReadonlySet<string>>(() => new Set());
  const [pressed, setPressed] = useState<Pressed | null>(null);
  const press = useRef<AbortController | null>(null);
  const cells = useRef(new Set<AbortController>());
  // Leaving the page stops what's being read for it.
  useEffect(() => {
    const [one, all] = [press, cells.current];
    return () => {
      one.current?.abort();
      for (const c of all) c.abort();
    };
  }, []);
  if (loaded === null) return null;

  const settle = (key: string, suggestion: ReviewSuggestion | null) => setFound((m) => new Map(m).set(key, suggestion));
  const keysOf = (asks: readonly DocumentAsk[]) => asks.flatMap((a) => a.columns.map((c) => cellKey(a.row, c)));
  const read = async (asks: readonly DocumentAsk[], signal: AbortSignal, onPress: (p: FillPress) => void, decided = 0) => {
    const keys = keysOf(asks);
    setReading((r) => new Set([...r, ...keys]));
    setLeft((m) => new Map([...m].filter(([k]) => !keys.includes(k))));
    let elsewhere = false;
    const done = (some: readonly string[]) => setReading((r) => new Set([...r].filter((k) => !some.includes(k))));
    const came = await pressFill(tableId, asks, {
      signal,
      decided,
      onPress,
      onDocument: (ask, suggestions, out) => {
        const own = keysOf([ask]);
        const by = new Map(suggestions.map((s) => [cellKey(s.rowId, s.columnId), s]));
        // A cell with nothing said of it was answered meanwhile.
        elsewhere ||= ask.columns.some((c) => !out.has(c) && !by.has(cellKey(ask.row, c)));
        setFound((m) => {
          const next = new Map(m);
          // What was there stays when the document couldn't be read again.
          for (const c of ask.columns) if (by.has(cellKey(ask.row, c)) || !out.has(c)) next.set(cellKey(ask.row, c), by.get(cellKey(ask.row, c)) ?? null);
          return next;
        });
        setLeft((m) => new Map([...m, ...[...out].map(([c, why]) => [cellKey(ask.row, c), why] as const)]));
        done(own);
      },
    });
    done(keys);
    if (elsewhere) router.refresh();
    return came;
  };

  return {
    suggestionAt: (key) => (found.has(key) ? found.get(key)! : (was.get(key) ?? null)),
    leftAt: (key) => left.get(key) ?? null,
    readingAt: (key) => reading.has(key),
    pressed,
    ask: (title, { asks, decided }) => {
      press.current?.abort();
      const controller = new AbortController();
      press.current = controller;
      // One round at a time: what's left of a document's questions is asked once the first of them are done.
      const again = asks.findIndex((a, i) => asks.findIndex((b) => b.row === a.row) !== i);
      const most = Math.min(TABLE_FILL_DOCUMENTS_MAX, again < 0 ? asks.length : again);
      const now = asks.slice(0, most);
      const about = { title, rest: asks.slice(most) };
      const say = (state: FillPress, running: boolean) => press.current === controller && setPressed({ ...about, state, running });
      say(newPress(now.length, decided), true);
      void read(now, controller.signal, (state) => say(state, true), decided).then((state) => say(state, false));
    },
    askCell: (rowId, question) => {
      const controller = new AbortController();
      cells.current.add(controller);
      void read([{ row: rowId, columns: [question.id], again: true }], controller.signal, () => {}).then((state) => {
        cells.current.delete(controller);
        if (state.ended && !controller.signal.aborted) notify(state.ended);
      });
    },
    stop: () => press.current?.abort(),
    close: () => setPressed(null),
    settle,
  };
}

/** How far a press is, and what it came to. */
export function FillBar({ fill }: { fill: TableFill }) {
  const p = fill.pressed;
  const rest = p && !p.running && p.state.ended === null ? p.rest : [];
  return (
    <div aria-live="polite" className="empty:hidden">
      {p ? (
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-line px-3 py-2 text-sm">
          <div className="min-w-0 flex-1 basis-60 break-words">
            <p className="font-medium text-ink">{p.title}</p>
            {p.running ? (
              <p className="flex items-center gap-2 text-ink-2">
                <Spinner /> {`${p.state.done} of ${p.state.documents} ${p.state.documents === 1 ? "document" : "documents"} read`}
              </p>
            ) : (
              <p className="text-ink-2">{[...pressSaid(p.state), ...(rest.length ? [`${rest.length} more to read.`] : [])].join(" ")}</p>
            )}
          </div>
          {p.running ? (
            <Button size="sm" onClick={fill.stop}>
              <Square aria-hidden className="fill-current" />
              Stop
            </Button>
          ) : (
            <>
              {rest.length ? (
                <Button size="sm" onClick={() => fill.ask(p.title, { asks: rest, decided: 0 })}>
                  Go on
                </Button>
              ) : null}
              <IconButton label="Close" size="sm" onClick={fill.close}>
                <X />
              </IconButton>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Asks for one empty cell: there when it's pointed at or reached by the keyboard, and always on a touch screen. */
export function AskCell({ where, onAsk }: { where: string; onAsk: () => void }) {
  return (
    <IconButton
      label={`Ask Spector: ${where}`}
      size="sm"
      onClick={onAsk}
      className="absolute top-1.5 right-1.5 opacity-100 group-hover/cell:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:opacity-0"
    >
      <SpectorMark size={14} />
    </IconButton>
  );
}

interface AtCell {
  fill: TableFill;
  cellId: string;
  question: ReviewQuestion;
  document: ReviewDocument;
  /** Puts the keyboard back on the cell. */
  onSettled: () => void;
}

/** Under an empty cell: that it's being read, or what came of asking when there's no suggestion to accept. */
export function CellAsked({ fill, cellId, question, document, onSettled }: AtCell) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const s = fill.suggestionAt(cellId);
  const left = fill.leftAt(cellId);
  const where = `${question.question}, ${document.name}`;
  if (fill.readingAt(cellId) || s?.reading) {
    return (
      <p className="flex items-center gap-1.5 px-3 pb-2 text-xs text-muted">
        <Spinner /> {fill.readingAt(cellId) ? "Spector is reading this document" : `Spector is reading this document for ${s!.askedByName}`}
      </p>
    );
  }
  const undo = () =>
    start(async () => {
      setError(null);
      const r = await dismissReviewSuggestion(s!.id, true);
      if (!r.ok) return setError(r.message);
      fill.settle(cellId, { ...s!, status: s!.answer === null ? "not_found" : "suggested" });
      onSettled();
    });
  const said = left ? LEFT_OUT_COPY[left] : s?.status === "not_found" ? notFoundSaid(s) : s?.status === "dismissed" ? "Suggestion dismissed." : null;
  if (!said && s?.status !== "cleared") return null;
  return (
    <div className="flex max-w-80 flex-col items-start gap-1 px-3 pb-2 text-xs text-muted">
      {said ? <p className="break-words">{said}</p> : null}
      <span className="-ml-2 flex flex-wrap gap-1">
        {!left && s?.status === "dismissed" ? (
          <Button size="xs" variant="ghost" disabled={pending} onClick={undo} aria-label={`Undo dismissing the suggestion: ${where}`}>
            Undo
          </Button>
        ) : null}
        <Button size="xs" variant="ghost" onClick={() => fill.askCell(document.id, question)} aria-label={`Ask Spector again: ${where}`}>
          Ask Spector again
        </Button>
      </span>
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** A suggestion in an empty cell: what Spector read, where, what to know of it, and the person's three choices. */
export function SuggestionView({
  fill,
  cellId,
  question,
  document,
  matterId,
  suggestion: s,
  onAccepted,
  onChange,
  onSettled,
}: AtCell & { matterId: string; suggestion: ReviewSuggestion; onAccepted: (cell: ReviewCell | null, taken: boolean) => void; /** Opens the editor on it. */ onChange: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const where = `${question.question}, ${document.name}`;
  const source = s.source!;
  const left = fill.leftAt(cellId);
  const notes = suggestionNotes(question.answerType, s);
  const accept = () =>
    start(async () => {
      setError(null);
      const r = await acceptReviewSuggestion(s.id);
      if (!r.ok) return setError(r.message);
      onAccepted(r.cell, r.taken);
    });
  const dismiss = () =>
    start(async () => {
      setError(null);
      const r = await dismissReviewSuggestion(s.id);
      if (!r.ok) return setError(r.message);
      fill.settle(cellId, { ...s, status: "dismissed" });
      onSettled();
    });
  return (
    <div role="group" aria-label={`Spector suggests: ${where}`} className="flex max-w-80 flex-col items-start gap-1 px-3 py-2">
      <span className="flex items-center gap-1 text-xs font-medium text-muted">
        <SpectorMark size={12} /> Spector suggests
      </span>
      <span className="break-words whitespace-pre-wrap text-ink">{formatAnswer(question.answerType, s.answer!)}</span>
      <span className="text-xs break-words text-ink-2">
        <q className="line-clamp-4">{source.quote}</q>{" "}
        <Link
          href={sourceHref(matterId, document.fileId, { ...source, stale: s.outdated })}
          className={`rounded-sm text-cta-ink underline underline-offset-2 ${FOCUS_RING}`}
        >
          Source p. {source.pageNo}{typedMark(source.typed)}
        </Link>
      </span>
      {[...notes, ...(left ? [LEFT_OUT_COPY[left]] : [])].map((note) => (
        <span key={note} className="text-xs break-words text-warn">
          {note}
        </span>
      ))}
      {fill.readingAt(cellId) || s.reading ? (
        <span className="flex items-center gap-1.5 text-xs text-muted">
          <Spinner /> Spector is reading this document again
        </span>
      ) : (
        <span className="mt-0.5 flex flex-wrap items-center gap-1">
          <Button size="xs" disabled={pending} onClick={accept} aria-label={`Accept: ${where}`}>
            Accept
          </Button>
          <Button size="xs" variant="ghost" data-cell={cellId} disabled={pending} onClick={onChange} aria-label={`Change: ${where}`}>
            Change
          </Button>
          <Button size="xs" variant="ghost" disabled={pending} onClick={dismiss} aria-label={`Dismiss: ${where}`}>
            Dismiss
          </Button>
          {s.outdated ? (
            <Button size="xs" variant="ghost" disabled={pending} onClick={() => fill.askCell(document.id, question)} aria-label={`Ask Spector again: ${where}`}>
              Ask again
            </Button>
          ) : null}
        </span>
      )}
      {error ? (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      ) : null}
    </div>
  );
}
