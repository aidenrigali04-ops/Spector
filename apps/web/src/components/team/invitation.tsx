"use client";

import type { Invitation, Standing } from "@spector/db";
import { X } from "lucide-react";
import { useState } from "react";
import { answerFirmInvitation } from "@/app/(paper)/(auth)/invitation-actions";
import { usePersistentState } from "@/lib/use-persistent-state";
import { Button, Dialog } from "../ui";
import { invited, setAside, whyNot } from "./invitation-words";

/** Join, unless something is in the way, and Decline. Joining says first what happens to a workspace of their own. */
export function AnswerInvitation({ invitation: i, now, size = "md" }: { invitation: Invitation; now: Standing; size?: "sm" | "md" }) {
  const [asking, setAsking] = useState<"join" | "decline" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blocked = whyNot(i, now) !== null;

  const answer = async (joining: boolean) => {
    setBusy(true);
    setError(null);
    const said = await answerFirmInvitation(i.firmId, joining).catch(() => ({ ok: false as const, error: "Couldn't send your answer. Try again." }));
    if (said.ok && said.joined) {
      // A page of its own, so nothing read at the firm they came from is left on it.
      window.location.assign("/dashboard");
      return;
    }
    setBusy(false);
    if (said.ok) setAsking(null);
    else setError(said.error);
  };

  const open = (what: "join" | "decline") => {
    setError(null);
    setAsking(what);
  };
  const wrong = error ? (
    <p role="alert" className="text-sm text-danger">
      {error}
    </p>
  ) : null;

  return (
    <>
      {blocked ? null : (
        <Button variant="primary" size={size} loading={busy && asking === null} disabled={busy} onClick={() => (now ? open("join") : void answer(true))}>
          Join
        </Button>
      )}
      <Button size={size} disabled={busy} onClick={() => open("decline")}>
        Decline
      </Button>
      {asking === null ? wrong : null}
      <Dialog
        open={asking === "join"}
        onOpenChange={(to) => (to || busy ? undefined : setAsking(null))}
        title={`Join ${i.firm}?`}
        footer={
          <>
            <Button disabled={busy} onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void answer(true)}>
              Join
            </Button>
          </>
        }
      >
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-ink-2">
          {now ? setAside(now.firm, i.firm).map((line) => <li key={line}>{line}</li>) : null}
        </ul>
        {wrong}
      </Dialog>
      <Dialog
        open={asking === "decline"}
        onOpenChange={(to) => (to || busy ? undefined : setAsking(null))}
        title={`Decline to join ${i.firm}?`}
        description={`${i.by ?? "Whoever invited you"} is told. They can invite you again.`}
        footer={
          <>
            <Button disabled={busy} onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={busy} onClick={() => void answer(false)}>
              Decline
            </Button>
          </>
        }
      >
        {wrong}
      </Dialog>
    </>
  );
}

/** Across the top of the app, for somebody who's in a firm or workspace already. One that has ended can be put away. */
export function InvitationBanner({ invitation: i, now }: { invitation: Invitation; now: Standing }) {
  const [away, setAway] = usePersistentState<string>(`spector:invitation:${i.firmId}`, "");
  if (i.ended && away === i.invitedAt) return null;
  const why = whyNot(i, now);
  return (
    <section aria-label={`Invitation to ${i.firm}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-cta-soft px-4 py-2.5 md:px-6">
      <p className="min-w-0 flex-1 basis-72 text-sm text-ink">
        <span className="font-medium">{invited(i)}</span>
        {why ? ` ${why}` : ""}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        {i.ended ? (
          <Button size="sm" variant="ghost" aria-label="Put this invitation away" onClick={() => setAway(i.invitedAt)}>
            <X className="size-4" aria-hidden />
          </Button>
        ) : (
          <AnswerInvitation invitation={i} now={now} size="sm" />
        )}
      </div>
    </section>
  );
}
