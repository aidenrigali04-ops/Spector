"use client";

import { reminderChoices, whenDue, type MessageRow } from "@spector/core/messages";
import { useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { askDesktop } from "./desktop";
import { TaskDialog } from "./task-dialog";
import { useMessages, type Asking } from "./use-messages";
import { VersionsDialog } from "./versions-dialog";
import { WhenDialog } from "./when-dialog";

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
  if (asking.about === "task") return <TaskDialog {...props} proposed={asking.proposed} onMade={asking.onMade} />;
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

/** When to be reminded of a message. */
export function RemindDialog({
  current,
  timeZone,
  onSet,
  ...props
}: Omit<DialogProps, "message"> & {
  /** The reminder there is. */
  current: string | null;
  timeZone: string;
  onSet: (at: string | null) => void;
}) {
  return (
    <WhenDialog
      {...props}
      title="Remind me about this message"
      description={current ? `You have a reminder for ${whenDue(current, new Date(), timeZone)}.` : "The message is kept in Later. If Spector is open at the time, it reminds you."}
      choices={(now) => reminderChoices(now, timeZone)}
      action="Set reminder"
      clear={current ? "Remove reminder" : undefined}
      timeZone={timeZone}
      onSet={(at) => {
        // The first reminder is when a browser is asked whether it may notify: before, the question would come from nowhere.
        if (at) void askDesktop();
        onSet(at);
      }}
    />
  );
}
