"use client";

import Link from "next/link";
import { useState } from "react";
import { recoveryReason, type RecoveryJob } from "@spector/core";
import { Button, Callout } from "@/components/ui";

const LINK = "font-medium text-ink underline underline-offset-2 hover:text-accent";

export type RecoveryRow = RecoveryJob & { stoppedLabel: string };

/**
 * The recovery list: background work that stopped before finishing, each with a Retry. Retrying sends the job
 * back to the queue, where it carries on from where it stopped: nothing it already saved is saved again.
 */
export function RecoveryList({ initial }: { initial: RecoveryRow[] }) {
  const [jobs, setJobs] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const [error, setError] = useState<string | null>(null);

  async function retry(id: string) {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/workflows/jobs/${id}/retry`, { method: "POST" });
      if (res.ok || res.status === 404) {
        // Not found means someone else already sent it back: either way it has left the list.
        setJobs((all) => all.filter((j) => j.id !== id));
        if (res.ok) setSent((n) => n + 1);
      } else {
        setError("That couldn't be sent back just now. Try again.");
      }
    } catch {
      setError("That couldn't be sent back just now. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex w-full max-w-[760px] flex-col gap-4">
      <p className="text-sm text-ink-2">
        Background work that stopped before it finished. Retry sends it back to the queue, where it carries on from where it stopped. Nothing here
        changes a record until a person approves it.
      </p>
      <p role="status" aria-live="polite" className="text-sm text-ink-2">
        {sent > 0 ? `${sent === 1 ? "1 job" : `${sent} jobs`} sent back to the queue.` : ""}
      </p>
      {error ? (
        <Callout tone="danger" title="Not sent back">
          {error}
        </Callout>
      ) : null}
      {jobs.length === 0 ? (
        <p className="text-sm text-muted">Nothing is stopped.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {jobs.map((j) => (
            <li key={j.id} data-testid="stopped-job" className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-line bg-card p-4">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 className="text-base font-semibold text-ink">{j.label}</h2>
                <p className="text-sm text-ink-2">
                  On{" "}
                  {j.matterId ? (
                    <Link href={`/matters/${j.matterId}`} className={LINK}>
                      {j.matterName ?? "A matter"}
                    </Link>
                  ) : j.clientId ? (
                    <Link href={`/clients/${j.clientId}`} className={LINK}>
                      {j.clientName ?? "A client"}
                    </Link>
                  ) : (
                    "the firm"
                  )}
                  . {recoveryReason(j.reason)} Stopped {j.stoppedLabel} after {j.attempts === 1 ? "1 try" : `${j.attempts} tries`}.
                </p>
                <p className="text-xs text-muted">
                  {j.consumer} v{j.version} · {j.topic}
                  {j.lastError ? ` · ${j.lastError}` : ""}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => retry(j.id)} disabled={busy !== null} aria-label={`Retry: ${j.label}, ${j.matterName ?? j.clientName ?? "the firm"}`}>
                {busy === j.id ? "Sending…" : "Retry"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
