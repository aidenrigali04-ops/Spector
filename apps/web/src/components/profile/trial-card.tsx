"use client";

import Link from "next/link";
import { useActionState } from "react";
import { startTrial, type TrialAnswer } from "@/app/(paper)/(onboarding)/onboarding/done/actions";
import { START_TRIAL, TRIAL_NOTE } from "@/components/site/links";
import { Button } from "@/components/ui";

/** Home's one card for an account made for a public page (S13): start the workspace, or go back to the page. */
export function TrialCard() {
  const [answer, action, pending] = useActionState<TrialAnswer>(startTrial, {});
  return (
    <section aria-labelledby="trial-card-title" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-line bg-paper px-4 py-3.5 text-left">
      <div className="min-w-0 flex-1 basis-64">
        <h2 id="trial-card-title" className="text-sm font-semibold text-ink">
          Use Spector for your cases
        </h2>
        <p className="mt-0.5 text-sm text-muted">{TRIAL_NOTE} Your public page stays free.</p>
        {answer.message ? (
          <p role="alert" className="mt-1 text-sm text-danger">
            {answer.message}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <Button asChild size="sm" variant="ghost">
          <Link href="/settings/profile">My page</Link>
        </Button>
        <form action={action}>
          <Button type="submit" size="sm" variant="primary" disabled={pending}>
            {pending ? "Starting…" : START_TRIAL}
          </Button>
        </form>
      </div>
    </section>
  );
}
