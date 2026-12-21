"use client";

import { useCallback, useRef, useState } from "react";
import type { Scope } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Dialog, Radios } from "@/components/ui";
import { landing } from "./occurrence";

/*
 * The question a change to a repeating event asks (M2, Slice 4b), after the change as in Google Calendar: this
 * event, this and following events, or all events. The first occurrence leaves out "following" (there it's all), and
 * an answer offers only this event or all. A choice that drops occurrences changed on their own says so under it.
 */

export interface ScopeQuestion {
  /** "Change repeating event", "Delete repeating event". */
  title: string;
  /** The choices, in order. */
  scopes: Scope[];
  /** What a choice costs, shown under it. */
  warn?: Partial<Record<Scope, string>>;
  /** Where the keyboard goes once it's answered (null is Cancel), when what it came from is gone. */
  returnTo?: (scope: Scope | null) => HTMLElement | null;
}

/** What a choice costs when occurrences changed on their own no longer line up. */
export const DROPS_ALL = "Changes to single events in the series will be lost.";
export const DROPS_FOLLOWING = "Changes to single events after this one will be lost.";
/** "This and following" makes a new series, which invites the series' guests again. */
export const ASKED_AGAIN = "Guests will be asked again.";

/**
 * What each choice costs for one occurrence: changes to single events, said only when there are some (an occurrence
 * someone may change knows; one that doesn't is warned as before), and guests asked again by a new series. A change
 * for all events loses single changes only when it gives the series a new time or rule (`resets`).
 */
export function scopeWarnings(
  event: { guests: readonly unknown[]; singleChanges?: { before: boolean; after: boolean } },
  { resets }: { resets: boolean },
): Partial<Record<Scope, string>> {
  const c = event.singleChanges;
  const following = [!c || c.after ? DROPS_FOLLOWING : null, event.guests.length ? ASKED_AGAIN : null].filter(Boolean).join(" ");
  const all = resets && (!c || c.before || c.after) ? DROPS_ALL : null;
  return { ...(following ? { following } : {}), ...(all ? { all } : {}) };
}

const LABEL: Record<Scope, string> = { this: "This event", following: "This and following events", all: "All events" };

/** The scopes to offer for a change to one occurrence: "following" only after the first. */
export function scopesFor(event: { firstOccurrence: boolean }): Scope[] {
  return event.firstOccurrence ? ["this", "all"] : ["this", "following", "all"];
}

/** The question's dialog, and `ask`, which opens it and settles with the choice, or null for Cancel. */
export function useRecurringChoice(): [React.ReactNode, (question: ScopeQuestion) => Promise<Scope | null>] {
  const [question, setQuestion] = useState<{ n: number; q: ScopeQuestion } | null>(null);
  const settle = useRef<((scope: Scope | null) => void) | null>(null);
  const ask = useCallback(
    (q: ScopeQuestion) =>
      new Promise<Scope | null>((resolve) => {
        // A question still open is answered Cancel: only one is ever asked at a time.
        settle.current?.(null);
        settle.current = resolve;
        // Opened outside any transition it's asked from (a drop waits, drawn where it landed, inside one): React holds
        // a transition's own updates until it ends, and this one ends only once the question is answered.
        queueMicrotask(() => setQuestion((was) => ({ n: (was?.n ?? 0) + 1, q })));
      }),
    [],
  );
  const answer = (scope: Scope | null) => {
    settle.current?.(scope);
    settle.current = null;
    setQuestion(null);
  };
  const element = question ? <RecurringChoice key={question.n} question={question.q} onAnswer={answer} /> : null;
  return [element, ask];
}

export function RecurringChoice({ question, onAnswer }: { question: ScopeQuestion; onAnswer: (scope: Scope | null) => void }) {
  const [scope, setScope] = useState<Scope>(question.scopes[0]!);
  const answered = useRef<Scope | null>(null);
  const answer = (choice: Scope | null) => {
    answered.current = choice;
    onAnswer(choice);
  };
  const { returnTo } = question;
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : answer(null))}
      onCloseAutoFocus={
        returnTo
          ? (e) => {
              e.preventDefault();
              landing(returnTo(answered.current))?.focus({ preventScroll: true });
            }
          : undefined
      }
      title={question.title}
      width={360}
      showClose={false}
      footer={
        <>
          <Button variant="secondary" onClick={() => answer(null)}>
            Cancel
          </Button>
          <Button onClick={() => answer(scope)}>OK</Button>
        </>
      }
    >
      {/* Enter answers with the choice, as OK does: a radio button itself takes no Enter. */}
      <div
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          answer(scope);
        }}
      >
        <Radios
          aria-label={question.title}
          value={scope}
          onValueChange={(v) => setScope(v as Scope)}
          options={question.scopes.map((s) => ({ value: s, label: LABEL[s], hint: question.warn?.[s] }))}
        />
      </div>
    </Dialog>
  );
}
