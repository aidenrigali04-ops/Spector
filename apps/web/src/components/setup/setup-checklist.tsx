"use client";

import type { SetupProgress } from "@spector/core";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { setChecklistHidden } from "@/app/(paper)/(app)/setup/actions";
import { focusComposer } from "@/components/shell/focus-composer";
import { useShell } from "@/components/shell/shell-context";
import { Button, IconButton } from "@/components/ui";

/*
 * The setup checklist (Phase 1, Slice 3): under Home's composer on the first screen, for owners and admins, while
 * a step is left. It takes no focus and never stands between anyone and the chat.
 */

export function SetupChecklist({ firmName, progress }: { firmName: string; progress: SetupProgress }) {
  const { notify } = useShell();
  const [hidden, setHidden] = useState(false);
  const [hiding, setHiding] = useState(false);
  if (hidden) return null;

  async function hide() {
    setHiding(true);
    const done = await setChecklistHidden(true);
    setHiding(false);
    if (!done.ok) {
      notify(done.message);
      return;
    }
    // The Hide button goes with the checklist: the composer takes the keyboard before it does.
    focusComposer();
    setHidden(true);
    notify("Checklist hidden. Settings → Firm opens the setup guide.");
  }

  return (
    <section aria-labelledby="setup-checklist-title" className="mt-4 rounded-lg border border-line bg-paper px-4 py-3.5 text-left">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="setup-checklist-title" className="text-sm font-semibold text-ink">
            Set up {firmName}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {progress.doneCount} of {progress.total} done
          </p>
        </div>
        {progress.next ? (
          <Button asChild size="sm" variant="secondary">
            <Link href={`/setup/${progress.next}`}>Continue setup</Link>
          </Button>
        ) : null}
        <IconButton label="Hide the setup checklist" size="sm" onClick={hide} disabled={hiding}>
          <X />
        </IconButton>
      </div>
      <ol className="mt-3 grid grid-cols-2 gap-x-3 gap-y-0.5 max-sm:grid-cols-1">
        {progress.steps.map((s, i) => (
          <li key={s.id}>
            <Link
              href={`/setup/${s.id}`}
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink"
            >
              <span
                aria-hidden
                className={
                  s.done
                    ? "grid size-4.5 shrink-0 place-items-center rounded-full bg-cta text-cta-fg"
                    : "grid size-4.5 shrink-0 place-items-center rounded-full border border-line-strong text-[10px] font-medium text-muted tabular-nums"
                }
              >
                {s.done ? <Check className="size-2.5" strokeWidth={3} /> : i + 1}
              </span>
              <span className={s.done ? "min-w-0 truncate text-muted line-through decoration-line-strong" : "min-w-0 truncate"}>{s.title}</span>
              {s.done ? <span className="sr-only">, done</span> : null}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
