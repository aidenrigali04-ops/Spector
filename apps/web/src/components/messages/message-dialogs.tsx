"use client";

import { zonedTime } from "@spector/core";
import { messageTime, reminderChoices, whenDue, type MessageRow } from "@spector/core/messages";
import { useRef, useState } from "react";
import { Button, Dialog, Field, Input } from "@/components/ui";
import { TaskDialog } from "./task-dialog";
import { useMessages, type Asking } from "./use-messages";
import { VersionsDialog } from "./versions-dialog";

/** The dialog for what's being asked about a message. The keyboard goes back to the message, or on when it's gone. */
export function MessageDialogs({ asking, onClose }: { asking: Asking; onClose: () => void }) {
  const { rows, timeZone, remind } = useMessages();
  // As it is now: it may have been edited since the dialog opened.
  const message = rows.find((r) => r.id === asking.message.id) ?? asking.message;
  const after = useRef(asking.back);
  const props: DialogProps = {
    message,
    onClose,
    onCloseAutoFocus: (e) => {
      e.preventDefault();
      after.current();
    },
  };
  if (asking.about === "task") return <TaskDialog {...props} />;
  if (asking.about === "versions") return <VersionsDialog {...props} />;
  if (asking.about === "remind")
    return <RemindDialog current={message.saved?.remindAt ?? null} timeZone={timeZone} onSet={(at) => remind(message, at)} onClose={onClose} onCloseAutoFocus={props.onCloseAutoFocus} />;
  return <DeleteDialog {...props} onDeleted={() => (after.current = asking.onward)} />;
}

export interface DialogProps {
  message: MessageRow;
  onClose: () => void;
  onCloseAutoFocus: (e: Event) => void;
}

function DeleteDialog({ message, onClose, onCloseAutoFocus, onDeleted }: DialogProps & { onDeleted: () => void }) {
  const { remove } = useMessages();
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    setBusy(true);
    await remove(message);
    onDeleted();
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Delete message?"
      description={message.pending ? "It was never sent." : "A record of it stays with the firm."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" loading={busy} onClick={() => void confirm()}>
            Delete
          </Button>
        </>
      }
    />
  );
}

/** The first reminder is when a browser is asked whether it may notify: before, the question would come from nowhere. */
function askToNotify() {
  if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission().catch(() => undefined);
}

/** When to be reminded of a message: a usual time, or a day and hour of your own. */
export function RemindDialog({
  current,
  timeZone,
  onSet,
  onClose,
  onCloseAutoFocus,
}: Omit<DialogProps, "message"> & {
  /** The reminder there is. */
  current: string | null;
  timeZone: string;
  onSet: (at: string | null) => void;
}) {
  const [opened] = useState(() => new Date());
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const custom = date && time ? zonedTime(date, time, timeZone) : null;
  const past = custom !== null && Date.parse(custom) <= opened.getTime();
  const set = (at: string | null) => {
    if (at) askToNotify();
    onSet(at);
    onClose();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title="Remind me about this message"
      description={current ? `You have a reminder for ${whenDue(current, opened, timeZone)}.` : "The message is kept in Later. If Messages is open at the time, Spector reminds you."}
      width={420}
      footer={
        <>
          {current ? (
            <Button variant="danger" className="mr-auto" onClick={() => set(null)}>
              Remove reminder
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!custom || past} onClick={() => set(custom)}>
            Set reminder
          </Button>
        </>
      }
    >
      <ul aria-label="When" className="-mx-2 flex flex-col">
        {reminderChoices(opened, timeZone).map((c) => (
          <li key={c.label}>
            <button type="button" onClick={() => set(c.at)} className="flex min-h-9 w-full items-center justify-between gap-3 rounded-md px-2 text-left text-sm text-ink outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
              {c.label}
              {c.label.startsWith("In ") ? <span className="text-muted">{messageTime(c.at, timeZone)}</span> : null}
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
