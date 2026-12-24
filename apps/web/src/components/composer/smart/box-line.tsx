"use client";

import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { Fix, Tone, Warning } from "@/lib/smart/warn";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

/*
 * One line inside the box, between the words and the buttons: what's wrong with the sentence and a press that puts it
 * right, or, when nothing is, what an app that can't be connected yet means for it.
 */

const FIX = cn(
  "tap-target inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-card px-3 text-sm font-medium text-ink shadow-raise transition-colors duration-[var(--dur-fast)] hover:bg-surface",
  FOCUS_RING,
);

const LOOK: Readonly<Record<Tone | "note", string>> = {
  problem: "bg-danger-soft text-danger",
  warn: "bg-warn-soft text-warn",
  note: "bg-surface text-ink-2",
};

function Line({ tone, icon, text, children }: { tone: Tone | "note"; icon: ReactNode; text: string; children: ReactNode }) {
  return (
    <div className={cn("flex animate-fade flex-wrap items-center gap-x-3 gap-y-2 rounded-lg py-2 pr-2 pl-3 text-sm", LOOK[tone])}>
      <p role="status" className="flex min-w-48 flex-1 items-start gap-2 [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
        {icon}
        <span>{text}</span>
      </p>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function WarningLine({ warning, onFix }: { warning: Warning; onFix: (fix: Fix) => void }) {
  return (
    <Line tone={warning.tone} icon={<TriangleAlert aria-hidden />} text={warning.text}>
      {warning.fixes.map((fix) =>
        fix.do === "open" ? (
          <a key={fix.label} href={fix.href} target="_blank" rel="noreferrer" className={FIX}>
            {fix.label}
            <ArrowUpRight aria-hidden className="size-3.5 text-icon" />
          </a>
        ) : (
          <button key={fix.label} type="button" onClick={() => onFix(fix)} className={FIX}>
            {fix.do === "time" ? <span className="sr-only">Change it to </span> : null}
            {fix.label}
          </button>
        ),
      )}
    </Line>
  );
}

/** An app named in the sentence that can't be connected yet: what Spector does instead, and where to read about it. */
export function AppLine({ name, logo, writes, onOpen }: { name: string; logo: ReactNode; writes: boolean; onOpen: () => void }) {
  return (
    <Line tone="note" icon={logo} text={writes ? `${name} isn’t connected yet. Spector writes it, you send it.` : `${name} isn’t connected yet.`}>
      <button type="button" onClick={onOpen} className={FIX}>
        See {name}
      </button>
    </Line>
  );
}
