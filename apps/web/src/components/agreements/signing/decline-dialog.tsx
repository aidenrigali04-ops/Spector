"use client";

import { useState, useTransition } from "react";
import { declineSigning } from "@/app/(paper)/(sign)/sign/[token]/actions";
import { Button, Dialog, Textarea } from "../../ui";

/** Declining, with the reason the firm reads. */
export function DeclineDialog({ token, firm, onClose }: { token: string; firm: string; onClose: (done: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const submit = () =>
    start(async () => {
      const r = await declineSigning(token, reason);
      if (!r.ok) {
        // The access code entered here has run out: closing refreshes the page, which asks for it again.
        if (r.error === "locked") {
          onClose(true);
          return;
        }
        setError(r.message);
        return;
      }
      onClose(true);
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose(false);
      }}
      title="Decline to sign"
      description={`${firm} is told, with your reason. Nobody else can sign it after you decline.`}
      footer={
        <>
          <Button variant="ghost" className="max-lg:min-h-11" onClick={() => onClose(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" className="max-lg:min-h-11" disabled={!reason.trim()} loading={busy} onClick={submit}>
            Decline
          </Button>
        </>
      }
    >
      <label className="flex flex-col gap-1.5 text-sm text-ink">
        Why are you declining?
        <Textarea value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} autoFocus invalid={!!error} className="max-lg:text-[16px]" />
      </label>
      {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
    </Dialog>
  );
}
