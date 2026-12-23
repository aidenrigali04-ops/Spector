"use client";

import { SETUP_STEPS, stepAfter, stepBefore, type SetupProgress, type SetupStepId } from "@spector/core";
import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { setChecklistHidden, startSetup } from "@/app/(paper)/(app)/setup/actions";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";
import { HOME_PATH } from "@/lib/site-routing";

/*
 * The guided setup's frame (Phase 1, Slice 3): the four steps on the left with what is done, the step on the
 * right under its title, and a footer that moves on. Every step can be skipped; none is required.
 */

const title = (id: SetupStepId) => SETUP_STEPS.find((s) => s.id === id)!.title;

export function SetupFrame({
  firmName,
  progress,
  started,
  hidden = false,
  current,
  children,
}: {
  firmName: string;
  progress: SetupProgress;
  started: boolean;
  /** The checklist is hidden from Home: the rail offers it back. */
  hidden?: boolean;
  current: SetupStepId;
  children: ReactNode;
}) {
  const step = progress.steps.find((s) => s.id === current)!;
  return (
    <div className="mx-auto flex w-full max-w-[1120px] gap-10 px-4 pt-6 pb-16 max-md:flex-col max-md:gap-6 md:px-8">
      <MarkSetupStarted started={started} />
      <SetupRail firmName={firmName} progress={progress} current={current} hidden={hidden} />
      <div className="min-w-0 flex-1">
        <header className="mb-6">
          <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">{step.title}</h1>
          <p className="mt-1 max-w-[60ch] text-sm text-muted">{step.blurb}</p>
        </header>
        {children}
        <SetupFooter current={current} done={step.done} />
      </div>
    </div>
  );
}

/** The four steps, ticked when done, the current one marked; each opens its step. */
export function SetupRail({
  firmName,
  progress,
  current,
  hidden = false,
}: {
  firmName: string;
  progress: SetupProgress;
  current: SetupStepId;
  hidden?: boolean;
}) {
  return (
    <aside className="w-60 shrink-0 max-md:w-full">
      <p className="px-2 text-sm font-semibold text-ink">Set up {firmName}</p>
      <p className="mt-0.5 px-2 text-xs text-muted">
        {progress.doneCount} of {progress.total} done
      </p>
      <div aria-hidden className="mx-2 mt-2.5 flex gap-1">
        {progress.steps.map((s) => (
          <span key={s.id} className={s.done ? "h-1 flex-1 rounded-full bg-cta" : "h-1 flex-1 rounded-full bg-line"} />
        ))}
      </div>
      <nav aria-label="Setup steps" className="mt-4">
        <ol className="flex flex-col gap-px max-md:flex-row max-md:gap-1 max-md:overflow-x-auto">
          {progress.steps.map((s, i) => (
            <li key={s.id}>
              <Link
                href={`/setup/${s.id}`}
                aria-current={s.id === current ? "step" : undefined}
                className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm whitespace-nowrap text-ink-2 transition-colors duration-[var(--dur-fast)] hover:bg-surface hover:text-ink aria-[current=step]:bg-surface-strong aria-[current=step]:font-medium aria-[current=step]:text-ink"
              >
                <span
                  aria-hidden
                  className={
                    s.done
                      ? "grid size-5 shrink-0 place-items-center rounded-full bg-cta text-cta-fg"
                      : "grid size-5 shrink-0 place-items-center rounded-full border border-line-strong text-[11px] font-medium text-muted tabular-nums"
                  }
                >
                  {s.done ? <Check className="size-3" strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0 truncate">{s.title}</span>
                {s.done ? <span className="sr-only">, done</span> : null}
              </Link>
            </li>
          ))}
        </ol>
      </nav>
      {hidden && !progress.complete ? <ShowChecklist /> : null}
    </aside>
  );
}

/** Back, and on: "Next: …" once the step is done, "Skip for now" until then, Home after the last. */
export function SetupFooter({ current, done }: { current: SetupStepId; done: boolean }) {
  const back = stepBefore(current);
  const next = stepAfter(current);
  return (
    <footer className="mt-8 flex items-center gap-3 border-t border-line pt-5">
      {back ? (
        <Button asChild variant="ghost">
          <Link href={`/setup/${back}`}>Back</Link>
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {next === null ? (
          <Button asChild variant="primary">
            <Link href={HOME_PATH}>Go to Home</Link>
          </Button>
        ) : done ? (
          <Button asChild variant="primary">
            <Link href={`/setup/${next}`}>Next: {title(next)}</Link>
          </Button>
        ) : (
          <Button asChild>
            <Link href={`/setup/${next}`}>Skip for now</Link>
          </Button>
        )}
      </div>
    </footer>
  );
}

/** Records, once, that the firm's setup was opened: Home stops sending its owner here. */
export function MarkSetupStarted({ started }: { started: boolean }) {
  const sent = useRef(false);
  useEffect(() => {
    if (started || sent.current) return;
    sent.current = true;
    void startSetup();
  }, [started]);
  return null;
}

/** Brings the hidden checklist back to Home, for the whole firm. */
function ShowChecklist() {
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className="mt-4 px-2">
      <p className="text-xs text-muted">The checklist is hidden from Home.</p>
      <Button
        variant="link"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const done = await setChecklistHidden(false);
            setFailed(done.ok ? null : done.message);
            if (!done.ok) return;
            // This note goes when the page refreshes: the step you're on keeps the keyboard.
            box.current?.closest("aside")?.querySelector<HTMLElement>("a[aria-current='step']")?.focus({ preventScroll: true });
            notify("The checklist is back on Home.");
          })
        }
      >
        Show it on Home
      </Button>
      <p role="status" className="text-xs text-danger">
        {failed}
      </p>
    </div>
  );
}
