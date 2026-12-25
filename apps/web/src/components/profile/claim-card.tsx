"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { closeClaimPrompt } from "@/app/(paper)/(app)/settings/profile/actions";
import { focusComposer } from "@/components/shell/focus-composer";
import { useShell } from "@/components/shell/shell-context";
import { Button, IconButton } from "@/components/ui";
import { memberPath } from "@/lib/sign-up-intent";
import type { ClaimKind } from "@/server/claim";

/** Home's one card for a lawyer or law student with no public page yet (S5). Closed once, it never comes back. */
export function ClaimCard({ kind }: { kind: ClaimKind }) {
  const { notify } = useShell();
  const [closed, setClosed] = useState(false);
  const [pending, start] = useTransition();
  if (closed) return null;
  const close = () =>
    start(async () => {
      const r = await closeClaimPrompt();
      if (!r.ok) return notify(r.message ?? "Couldn't close that. Try again.");
      // The button goes with the card: the composer takes the keyboard before it does.
      focusComposer();
      setClosed(true);
      notify("Closed. You can create your page any time in Settings → Your profile.");
    });
  return (
    <section aria-labelledby="claim-card-title" className="mt-4 flex items-start gap-3 rounded-lg border border-line bg-paper px-4 py-3.5 text-left">
      <div className="min-w-0 flex-1">
        <h2 id="claim-card-title" className="text-sm font-semibold text-ink">
          Create your free profile
        </h2>
        <p className="mt-0.5 text-sm text-muted">
          {kind === "student"
            ? "A page firms can find you by. You choose what it says."
            : "A page clients can find you by. You choose what it says, and it stays yours if you change firms."}
        </p>
      </div>
      <Button asChild size="sm" variant="secondary">
        <Link href={memberPath(kind === "student" ? "intern" : "claim")}>Start</Link>
      </Button>
      <IconButton label="Close this card for good" size="sm" onClick={close} disabled={pending}>
        <X />
      </IconButton>
    </section>
  );
}
