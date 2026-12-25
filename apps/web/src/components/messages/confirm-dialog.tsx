"use client";

import { useState } from "react";
import { Button, Dialog } from "@/components/ui";
import type { Result } from "@/server/messages/write";
import { offline } from "./use-messages";

export interface ConfirmDialogProps {
  title: string;
  description: string;
  /** What the button says. */
  action: string;
  /** It takes something away. */
  danger?: boolean;
  run: () => Promise<Result<unknown>>;
  onDone?: () => void;
  onClose: () => void;
  onCloseAutoFocus?: (e: Event) => void;
}

/** Asks before something that's hard to take back. */
export function ConfirmDialog({ title, description, action, danger = false, run, onDone, onClose, onCloseAutoFocus }: ConfirmDialogProps) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setProblem(null);
    const r = await run().catch(offline("Nothing changed."));
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    onClose();
    onDone?.();
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      onCloseAutoFocus={onCloseAutoFocus}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={danger ? "destructive" : "primary"} loading={busy} onClick={() => void confirm()}>
            {action}
          </Button>
        </>
      }
    >
      {problem ? (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      ) : null}
    </Dialog>
  );
}
