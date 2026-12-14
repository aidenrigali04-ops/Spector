"use client";

import { cleanChoices, MAX_CHOICE_LENGTH, MAX_CHOICES } from "@spector/core/agreements";
import { Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Button, IconButton, Input } from "../ui";

/*
 * A dropdown's choices, beside the text as PandaDoc's dropdown settings: one line each, in the order the signer
 * sees them. Enter adds a choice under the one you're on, Backspace on an empty one removes it, ↑ and ↓ move
 * between them and ⌥↑ / ⌥↓ move a choice up or down. A choice is kept once: one already there is flagged, not
 * kept twice. Each change is kept as it's made (on leaving a line, adding, removing or moving), tidied by
 * `cleanChoices`; with none left the signer types an answer, as the hint says.
 */

const same = (a: string[] | null, b: string[] | null) => JSON.stringify(a) === JSON.stringify(b);

export function DropdownChoices({ choices, onChange }: { choices: string[] | null; onChange: (next: string[] | null) => void }) {
  const [rows, setRows] = useState<string[]>(() => choices ?? [""]);
  // What the rows were last read from: undo, or the chat, can change the choices while the panel is open.
  const [readFrom, setReadFrom] = useState(choices);
  const [repeated, setRepeated] = useState<number | null>(null);
  if (!same(choices, readFrom)) {
    setReadFrom(choices);
    if (!same(choices, cleanChoices(rows))) {
      setRows(choices ?? [""]);
      setRepeated(null);
    }
  }
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const focusNext = useRef<{ at: number; end?: boolean } | null>(null);
  useLayoutEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const input = inputs.current[want.at];
    input?.focus();
    if (want.end && input) input.setSelectionRange(input.value.length, input.value.length);
  });

  /** Keeps these rows: the choices are what's left of them, tidied. */
  const keep = (next: string[]) => {
    setRows(next);
    const kept = cleanChoices(next);
    if (!same(kept, choices)) {
      setReadFrom(kept);
      onChange(kept);
    }
  };
  /** Which row repeats one above it (case ignored), if any. */
  const repeatOf = (list: string[], at: number) => {
    const mine = list[at]!.trim().toLowerCase();
    return mine !== "" && list.some((other, n) => n < at && other.trim().toLowerCase() === mine);
  };

  const full = rows.length >= MAX_CHOICES;
  const add = (after: number) => {
    if (full) return;
    const next = [...rows.slice(0, after + 1), "", ...rows.slice(after + 1)];
    focusNext.current = { at: after + 1 };
    keep(next);
  };
  const remove = (at: number) => {
    const next = rows.length > 1 ? rows.filter((_, n) => n !== at) : [""];
    // To the choice above, as Backspace in a list does; the first goes to the one that's now first.
    focusNext.current = { at: Math.max(0, at - 1), end: true };
    setRepeated(null);
    keep(next);
  };
  const move = (at: number, by: -1 | 1) => {
    const to = at + by;
    if (to < 0 || to >= rows.length) return;
    const next = [...rows];
    [next[at], next[to]] = [next[to]!, next[at]!];
    focusNext.current = { at: to };
    setRepeated(null);
    keep(next);
  };

  const listed = cleanChoices(rows);
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium text-ink-2">Choices</legend>
      <ol className="flex flex-col gap-1.5">
        {rows.map((value, at) => (
          <li key={at} className="flex items-center gap-1">
            <span aria-hidden className="w-4 shrink-0 text-right text-xs text-muted tabular-nums">
              {at + 1}
            </span>
            <Input
              ref={(el) => {
                inputs.current[at] = el;
              }}
              inputSize="sm"
              className="min-w-0 flex-1"
              aria-label={`Choice ${at + 1}`}
              aria-invalid={repeated === at || undefined}
              aria-describedby={repeated === at ? "dropdown-choice-repeated" : undefined}
              value={value}
              placeholder={`Option ${at + 1}`}
              maxLength={MAX_CHOICE_LENGTH}
              onChange={(e) => {
                const next = [...rows];
                next[at] = e.target.value;
                setRows(next);
                if (repeated === at) setRepeated(null);
              }}
              onBlur={() => {
                if (repeatOf(rows, at)) setRepeated(at);
                keep(rows);
              }}
              onKeyDown={(e) => {
                // Enter that picks a word in a Japanese or Chinese input method belongs to it.
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (repeatOf(rows, at)) {
                    setRepeated(at);
                    return;
                  }
                  add(at);
                } else if (e.key === "Backspace" && value === "" && rows.length > 1) {
                  e.preventDefault();
                  remove(at);
                } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  const by = e.key === "ArrowUp" ? -1 : 1;
                  e.preventDefault();
                  if (e.altKey) move(at, by);
                  else inputs.current[at + by]?.focus();
                }
              }}
            />
            <IconButton
              label={value.trim() ? `Remove ${value.trim()}` : `Remove choice ${at + 1}`}
              variant="ghost"
              size="sm"
              disabled={rows.length === 1 && value === ""}
              onClick={() => remove(at)}
            >
              <X aria-hidden />
            </IconButton>
          </li>
        ))}
      </ol>
      {repeated !== null ? (
        <p id="dropdown-choice-repeated" role="alert" className="text-xs text-danger">
          “{rows[repeated]?.trim()}” is already a choice.
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" disabled={full} onClick={() => add(rows.length - 1)}>
          <Plus aria-hidden />
          Add a choice
        </Button>
        <span className="text-xs text-muted tabular-nums">{full ? `Up to ${MAX_CHOICES}` : `${listed?.length ?? 0} of ${MAX_CHOICES}`}</span>
      </div>
      <p className="text-xs text-muted">{listed ? "Enter adds a choice · ⌥↑ ⌥↓ reorder" : "With no choices, the signer types an answer."}</p>
    </fieldset>
  );
}
