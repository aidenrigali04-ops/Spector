"use client";

import { KeyRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { enterAccessCode } from "@/app/(paper)/(sign)/sign/[token]/actions";
import type { SigningLock } from "@/server/agreements/signing";
import { SpectorWordmark } from "../../brand/logos";
import { Button, Callout, Input } from "../../ui";

/*
 * A link that asks for an access code, before anything of the agreement is shown: the firm and the recipient's
 * first name only. The code came from the firm, by phone or in person, never in the message. Five wrong tries
 * lock it for fifteen minutes, said as how long is left.
 */

export function AccessPrompt({ token, lock }: { token: string; lock: SigningLock }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Minutes left on a lock, as the database counted them when it said so.
  const [lockedMinutes, setLockedMinutes] = useState<number | null>(lock.minutes_left);
  const [busy, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await enterAccessCode(token, code);
      if (r.ok) {
        router.refresh();
        return;
      }
      setLockedMinutes(r.lockedMinutes);
      setError(r.lockedMinutes ? null : r.message);
      if (!r.lockedMinutes) setCode("");
    });

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-5 px-6 py-10 text-center">
      <SpectorWordmark size={22} />
      <span aria-hidden className="flex size-11 items-center justify-center rounded-full bg-cta-soft text-cta-ink">
        <KeyRound className="size-5" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-semibold text-ink">Enter your access code</h1>
        <p className="text-sm text-muted">
          {lock.name ? `${lock.name}, ` : ""}
          {lock.firm} gave you a code to open this agreement, by phone or in person. It isn&apos;t in the message you were sent.
        </p>
      </div>
      <form
        className="flex w-full flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim() && !busy) submit();
        }}
      >
        <Input
          aria-label="Access code"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={40}
          autoFocus
          invalid={!!error}
          className="h-11 text-center font-mono text-[16px] tracking-[0.2em]"
        />
        <Button type="submit" variant="primary" size="lg" className="min-h-11" loading={busy} disabled={!code.trim()}>
          Open the agreement
        </Button>
      </form>
      <div aria-live="polite" className="w-full empty:hidden">
        {lockedMinutes ? (
          <Callout tone="warn" title="Too many tries">
            Try again in {lockedMinutes} {lockedMinutes === 1 ? "minute" : "minutes"}, or ask {lock.firm} for the code.
          </Callout>
        ) : error ? (
          <p className="text-sm text-danger">{error}</p>
        ) : null}
      </div>
      <p className="text-xs text-muted">Don&apos;t have it? Ask {lock.firm}: they can tell you again, or set a new one.</p>
    </main>
  );
}
