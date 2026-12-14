"use client";

import { useId, useState } from "react";
import type { TriggerMoveOption } from "@/app/(paper)/(app)/calendar/actions";
import { Button, Checkbox, Dialog } from "@/components/ui";
import { dayLabel as day } from "./event-form";

/*
 * A deadline's trigger moved, and other deadlines count from it: they move only once a person has looked. Each is
 * listed with its old and new date, ticked, and says when a weekend moved it. One the person can't change is
 * listed unticked, with whom to ask. "Move N deadlines" saves them with this one; "Only this one" saves it alone.
 */

/** "Mon, Dec 7 to Thu, Dec 10", with the year at the end, and on the first date too when the two differ. */
function span(from: string, to: string, year = false): string {
  const across = from.slice(0, 4) !== to.slice(0, 4);
  return `${day(from, across)} to ${day(to, year || across)}`;
}

export function TriggerReview({
  open,
  trigger,
  moves,
  busy = false,
  onSave,
  onCancel,
}: {
  open: boolean;
  /** What the deadlines count from, and its old and new date. */
  trigger: { name: string; from: string; to: string };
  moves: TriggerMoveOption[];
  /** The save is on its way: hold the dialog as it is. */
  busy?: boolean;
  /** The ids of the other deadlines to move with this one; none for "Only this one". */
  onSave: (move: string[]) => void;
  onCancel: () => void;
}) {
  const listId = useId();
  const [ticked, setTicked] = useState(() => new Set(moves.filter((m) => m.canMove).map((m) => m.id)));
  const n = ticked.size;
  const toggle = (id: string, on: boolean) =>
    setTicked((all) => {
      const next = new Set(all);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next || busy ? undefined : onCancel())}
      title="Move the deadlines on this trigger?"
      description={`${trigger.name} moves from ${span(trigger.from, trigger.to, true)}.`}
      width={520}
      showClose={false}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => onSave([])}>
            Only this one
          </Button>
          <Button variant="primary" size="sm" disabled={busy || n === 0} loading={busy} onClick={() => onSave(moves.filter((m) => ticked.has(m.id)).map((m) => m.id))}>
            {n === 0 ? "Move deadlines" : `Move ${n} ${n === 1 ? "deadline" : "deadlines"}`}
          </Button>
        </>
      }
    >
      <p id={listId} className="text-sm text-ink-2">
        These deadlines count from it too.
      </p>
      <ul aria-labelledby={listId} className="mt-2 divide-y divide-line rounded-md border border-line">
        {moves.map((m) => {
          const boxId = `${listId}-${m.id}`;
          return (
            <li key={m.id} className="flex items-start gap-3 px-3 py-2.5">
              <Checkbox
                id={boxId}
                className="mt-0.5"
                checked={ticked.has(m.id)}
                disabled={!m.canMove || busy}
                onCheckedChange={(on) => toggle(m.id, on === true)}
              />
              <label htmlFor={boxId} className="min-w-0 flex-1 text-sm">
                <span className="block font-medium text-ink [overflow-wrap:anywhere]">{m.title}</span>
                <span className="block text-ink-2 tabular-nums">
                  {span(m.from, m.to)}
                  {m.rolled ? <span className="text-muted">. Moved off the weekend</span> : null}
                </span>
                {m.canMove ? null : <span className="block text-muted">Ask {m.who ?? "its responsible attorney"} to move it</span>}
              </label>
            </li>
          );
        })}
      </ul>
    </Dialog>
  );
}
