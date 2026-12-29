"use client";

import { WRITE_PICKS_MAX, WRITE_REQUEST_MAX, type PassageLink } from "@spector/core/docs";
import type { RecordLink } from "@spector/core";
import { clsx } from "clsx";
import { ArrowUp, ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { BringIn, BroughtIn, type Brought } from "../ai/bring-in";
import { RecordLinks } from "../ai/record-links";
import { Button, FOCUS_RING, IconButton } from "../ui";
import { PassageButton } from "./passage-button";

/*
 * What Help me write and a change to a selection share (Slice 8, Task 39): the box a request is typed in, what's asked
 * of a draft that came back, which draft is shown, and what it's from. The assistant's box takes an @ the same way.
 */

export const CHANGE_LABEL = "What to change";
export const SUGGEST_IT = "Suggest it";
export const READS_THE_FILE = "Spector reads this document and its client's file. Bring in another with @.";

const FIELD =
  "w-full resize-none rounded-md border border-line-strong bg-paper px-3 text-base leading-[22px] text-ink outline-none placeholder:text-faint [field-sizing:content] focus:border-cta focus:shadow-[0_0_0_3px_var(--focus-halo)] md:text-sm";
/** Enter sends, ⇧Enter is a new line; one that picks a word while writing in another script does neither. */
const sends = (e: KeyboardEvent, send: () => void) => {
  if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
  e.preventDefault();
  send();
};

/**
 * The @ button of a box that's typed in. An @ typed there opens its search too, and what's picked is named in its place:
 * `onChange` is the box's.
 */
export function useBringIn({
  field,
  text,
  onText,
  limit,
  picks,
  onPicks,
  disabled,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  text: string;
  onText: (text: string) => void;
  /** The most the box holds. */
  limit: number;
  picks: readonly Brought[];
  onPicks: (picks: readonly Brought[]) => void;
  disabled: boolean;
}): { onChange: (e: ChangeEvent<HTMLTextAreaElement>) => void; button: ReactNode } {
  const [picking, setPicking] = useState(false);
  /** Where the @ was typed: what's picked is named there. */
  const typed = useRef<number | null>(null);
  const caret = useRef<number | null>(null);
  return {
    onChange: (e) => {
      const { value, selectionStart: end } = e.target;
      const at = end - 1;
      if (value.length === text.length + 1 && value[at] === "@" && !/\S/.test(value[at - 1] ?? "") && picks.length < WRITE_PICKS_MAX && !disabled) {
        typed.current = at;
        setPicking(true);
      }
      onText(value);
    },
    button: (
      <BringIn
        open={picking}
        onOpenChange={(open) => {
          if (open) typed.current = null;
          setPicking(open);
        }}
        picked={picks}
        max={WRITE_PICKS_MAX}
        disabled={disabled}
        onPick={(pick) => {
          const at = typed.current;
          onPicks([...picks, pick]);
          if (at !== null && text[at] === "@") {
            onText(`${text.slice(0, at)}${pick.label}${text.slice(at + 1)}`.slice(0, limit));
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
    ),
  };
}

/** A request in one's own words, and what's brought into it with @. */
export function RequestField({
  field,
  label,
  placeholder,
  hint,
  request,
  onRequest,
  picks,
  onPicks,
  busy,
  onSend,
}: {
  field: RefObject<HTMLTextAreaElement | null>;
  label: string;
  placeholder: string;
  /** Under it, until something is brought in. */
  hint: string;
  request: string;
  onRequest: (request: string) => void;
  picks: readonly Brought[];
  onPicks: (picks: readonly Brought[]) => void;
  busy: boolean;
  onSend: () => void;
}) {
  const { onChange, button } = useBringIn({ field, text: request, onText: onRequest, limit: WRITE_REQUEST_MAX, picks, onPicks, disabled: busy });
  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={field}
        aria-label={label}
        placeholder={placeholder}
        value={request}
        rows={3}
        maxLength={WRITE_REQUEST_MAX}
        readOnly={busy}
        onChange={onChange}
        onKeyDown={(e) => sends(e, onSend)}
        className={clsx(FIELD, "max-h-48 min-h-[62px] py-2")}
      />
      <div className="flex items-start gap-2">
        {button}
        <div className="min-w-0 flex-1 self-center">
          {picks.length ? (
            <BroughtIn picked={picks} onRemove={busy ? undefined : (id) => onPicks(picks.filter((p) => p.id !== id))} />
          ) : (
            <p className="text-xs text-muted">{hint}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Which draft of how many is shown, beside the card's title. */
export function Which({ shown, of, disabled, onShow }: { shown: number; of: number; disabled: boolean; onShow: (index: number) => void }) {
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

/** What was asked for, over what came back, and the way back to it. */
export function Asked({ children, disabled, onChange }: { children: ReactNode; disabled: boolean; onChange: () => void }) {
  return (
    <p className="flex items-start gap-2 text-xs text-muted">
      <span className="line-clamp-2 min-w-0 flex-1 break-words">{children}</span>
      <button type="button" disabled={disabled} onClick={onChange} className={clsx("shrink-0 rounded-sm text-cta-ink underline-offset-2 hover:underline disabled:text-faint", FOCUS_RING)}>
        Change the request
      </button>
    </p>
  );
}

/** The passages and the records a draft's facts came from, each to open. */
export function CameFrom({ from, records, onGoTo }: { from: readonly PassageLink[]; records: readonly RecordLink[]; onGoTo: (link: PassageLink) => void }) {
  if (!from.length && !records.length) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      From
      {from.map((link) => (
        <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
      ))}
      <RecordLinks records={records} />
    </p>
  );
}

/** Under what came back: a change to it in one's own words, the usual ones, and putting it in the text. */
export function DraftFooter({ busy, canWrite, label = SUGGEST_IT, goesIn = "Goes in as your suggestion, to accept or reject.", what = "document", again = "Try again", fixed = false, onSuggest, onStop, onChange, onAgain }: { busy: boolean; canWrite: boolean; label?: string; goesIn?: string; what?: string; again?: string; /** Too long to change here. */ fixed?: boolean; onSuggest: () => void; onStop: () => void; onChange: (change: string) => void; onAgain: () => void }) {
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
      {fixed ? null : <form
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
      </form>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={!canWrite} onClick={onSuggest}>
          {label}
        </Button>
        {fixed ? null : (
          <>
            <Button size="sm" disabled={!canWrite} onClick={() => onChange("Make it shorter.")}>
              Shorter
            </Button>
            <Button size="sm" disabled={!canWrite} onClick={() => onChange("Make it more formal.")}>
              More formal
            </Button>
          </>
        )}
        <Button size="sm" disabled={!canWrite} onClick={onAgain}>
          {again}
        </Button>
      </div>
      {fixed ? <p className="text-xs text-ink-2">It&apos;s too long to change here. Use it, then select the part to change.</p> : null}
      <p className="text-xs text-muted">{canWrite ? goesIn : `You can't edit this ${what} right now.`}</p>
    </div>
  );
}
