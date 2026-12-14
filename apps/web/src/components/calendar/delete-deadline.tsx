"use client";

import { useId, useState } from "react";
import { Button, Dialog, Field, Textarea } from "@/components/ui";

/*
 * Deleting a deadline asks why. A deadline is the one event that can't slip quietly, so the reason goes to the
 * audit log with it, and "Delete deadline" stays off until there is one. Ctrl or Cmd+Enter deletes, as a comment
 * box sends.
 */

export function DeleteDeadline({
  title,
  open,
  busy = false,
  onCancel,
  onDelete,
  onCloseAutoFocus,
}: {
  /** The deadline's title, so the person sees which one goes. */
  title: string;
  open: boolean;
  /** The delete is on its way: hold the dialog as it is. */
  busy?: boolean;
  onCancel: () => void;
  /** The reason, trimmed. */
  onDelete: (reason: string) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const formId = useId();
  const [reason, setReason] = useState("");
  const why = reason.trim();
  const submit = () => {
    if (why && !busy) onDelete(why);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next || busy ? undefined : onCancel())}
      title="Delete deadline?"
      description={
        <>
          <span className="font-medium text-ink">{title}</span> comes off the calendar and stops reminding. The reason goes to the audit log.
        </>
      }
      width={440}
      showClose={false}
      onCloseAutoFocus={onCloseAutoFocus}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" form={formId} variant="destructive" size="sm" disabled={!why || busy} loading={busy}>
            Delete deadline
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Why is it being deleted?">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              autoFocus
              required
              maxLength={500}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submit();
                }
              }}
            />
          )}
        </Field>
      </form>
    </Dialog>
  );
}
