"use client";

import { Button } from "@/components/ui-classic/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui-classic/dialog";
import { announceChecksChanged } from "@/lib/use-recent-checks";
import {
  DELETE_CANCEL_LABEL,
  DELETE_DESCRIPTION,
  DELETE_LABEL,
  DELETE_TITLE,
  deleteCheckRequest,
  type DeleteResult,
} from "@/lib/delete-check";
import { Trash2 } from "lucide-react";
import { useRef, useState } from "react";

type Failure = Extract<DeleteResult, { kind: "failed" }>;

/**
 * A quiet "Delete" action for one finished or stopped check, behind a dialog. The dialog stays open, with
 * the reason, when the server can't delete (Try again, or "Stop it first" for a running check). When it
 * works, `onDeleted` is called once and the owner of this button decides where focus goes: the button
 * itself is usually gone by then.
 */
export function DeleteCheck({
  checkId,
  name,
  onDeleted,
}: {
  checkId: string;
  /** The check's document name, so each row's button says which check it deletes. */
  name?: string;
  onDeleted: (checkId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const done = useRef(false);
  /** Set at once on the first click, before React has re-rendered the button off. */
  const inFlight = useRef(false);

  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setFailure(null);
    const result = await deleteCheckRequest(checkId);
    inFlight.current = false;
    setBusy(false);
    if (result.kind === "failed") {
      setFailure(result);
      return;
    }
    done.current = true;
    setOpen(false);
    announceChecksChanged(checkId);
    onDeleted(checkId);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (next) setFailure(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={name ? `${DELETE_LABEL} ${name}` : undefined}>
          <Trash2 aria-hidden />
          {DELETE_LABEL}
        </Button>
      </DialogTrigger>
      <DialogContent
        showClose={false}
        // Nothing dismisses it while the request is out: the answer decides what happens next.
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onPointerDownOutside={(e) => busy && e.preventDefault()}
        onInteractOutside={(e) => busy && e.preventDefault()}
        // After a delete the owner places focus; otherwise it goes back to this button.
        onCloseAutoFocus={(e) => {
          if (done.current) e.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>{DELETE_TITLE}</DialogTitle>
          <DialogDescription>{DELETE_DESCRIPTION}</DialogDescription>
        </DialogHeader>
        {failure ? (
          <p role="alert" className="text-small">
            {failure.message}
          </p>
        ) : null}
        {/* Polite, and always present, so the change is announced when it fills. */}
        <p role="status" className="sr-only">
          {busy ? "Deleting" : ""}
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={busy}>
              {DELETE_CANCEL_LABEL}
            </Button>
          </DialogClose>
          {failure && !failure.retry ? null : (
            <Button variant="destructive" disabled={busy} onClick={() => void confirm()}>
              {busy ? "Deleting…" : failure ? "Try again" : DELETE_LABEL}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
