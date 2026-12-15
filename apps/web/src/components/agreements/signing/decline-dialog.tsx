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
      try {
        const r = await declineSigning(token, reason);
        // Declined, or it's moved on since (signed in another tab, withdrawn, the access code ran out): closing reads
        // the page again, which says where it stands.
        if (r.ok || r.error === "locked" || r.error === "closed" || r.error === "not_found") onClose(true);
        else setError(r.message);
      } catch {
        setError("That didn't go through. Check your connection and try again.");
      }
    });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o && !busy) onClose(false);
      }}
      title="Decline to sign"
      description={`${firm} sees that you declined, and why. Nobody else can sign it after that.`}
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
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
