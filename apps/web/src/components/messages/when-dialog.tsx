"use client";

import { zonedTime } from "@spector/core";
import { messageTime, type ScheduleChoice } from "@spector/core/messages";
import { useState } from "react";
import { Button, Dialog, Field, Input } from "@/components/ui";

export interface WhenDialogProps {
  title: string;
  description: string;
  /** The usual times. One that's a while from now says when that is. */
  choices: (now: Date) => ScheduleChoice[];
  /** What the button for a time of your own says. */
  action: string;
  /** What the button that takes back the time there is says. */
  clear?: string;
  timeZone: string;
  onSet: (at: string | null) => void;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/** Asks for a time: a usual one, or a day and an hour of your own. */
export function WhenDialog({ title, description, choices, action, clear, timeZone, onSet, onClose, onCloseAutoFocus }: WhenDialogProps) {
  const [opened] = useState(() => new Date());
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const custom = date && time ? zonedTime(date, time, timeZone) : null;
  const past = custom !== null && Date.parse(custom) <= opened.getTime();
  const set = (at: string | null) => {
    onSet(at);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title={title}
      description={description}
      width={420}
      footer={
        <>
          {clear ? (
            <Button variant="danger" className="mr-auto" onClick={() => set(null)}>
              {clear}
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!custom || past} onClick={() => set(custom)}>
            {action}
          </Button>
        </>
      }
    >
      <ul aria-label="When" className="-mx-2 flex flex-col">
        {choices(opened).map((c) => (
          <li key={c.label}>
            <button type="button" onClick={() => set(c.at)} className="flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
              {c.label}
              {/^(In|For) /.test(c.label) ? <span className="text-muted">{messageTime(c.at, timeZone)}</span> : null}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-3 border-t border-line pt-3">
        <Field label="Date" error={past ? "Pick a time that hasn’t passed." : undefined}>
          {(f) => <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Time">{(f) => <Input id={f.id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
      </div>
    </Dialog>
  );
}
