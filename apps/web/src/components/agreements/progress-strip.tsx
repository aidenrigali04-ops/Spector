"use client";

import { RECIPIENT_COLORS, stepNow, type SigningStep } from "@spector/core/agreements";
import { clsx } from "clsx";
import { Ban, Check, Clock, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";

/*
 * How far an agreement has gone, above its page: the draft, its approval, each signer in turn, the client's record
 * and the copies, with where it is now marked and what it's waiting for. The steps are core's (signingSteps); a step
 * with somewhere to go opens it: a signer's, their row in Recipients; the record's, the client; the copies, what's
 * still to pass on.
 */

/** A step's state in words, for a reader who can't see its mark. */
const STATE: Record<SigningStep["state"], string> = {
  done: "Done",
  current: "Now",
  todo: "To come",
  stopped: "Stopped here",
  skipped: "Not reached",
};

const DETAIL: Record<SigningStep["tone"], string> = {
  neutral: "text-muted",
  blue: "text-cta-ink",
  ok: "text-ok",
  warn: "text-warn",
  danger: "text-danger",
};

export function ProgressStrip({
  steps,
  colors,
  clientHref,
  onSigners,
  onCopies,
}: {
  steps: SigningStep[];
  /** Each recipient's colour, by id: a signer's number wears theirs, as their boxes on the page do. */
  colors: Record<string, number>;
  clientHref: string;
  /** Shows a step's signers in Recipients (none yet: where they're added). */
  onSigners: (recipientIds: string[]) => void;
  onCopies: () => void;
}) {
  const now = stepNow(steps);
  const over = steps.every((s) => s.state === "done");
  const strip = useRef<HTMLDivElement>(null);

  // On a narrow screen it scrolls sideways: where the agreement is now starts in view.
  useEffect(() => {
    const box = strip.current;
    const step = box?.querySelectorAll("li")[now - 1];
    if (box && step) box.scrollLeft = step.offsetLeft - (box.clientWidth - step.offsetWidth) / 2;
  }, [now]);

  return (
    <div ref={strip} className="scroll-quiet relative shrink-0 overflow-x-auto border-b border-line bg-paper">
      <ol
        aria-label={over ? "Signing progress: all done" : `Signing progress: step ${now} of ${steps.length}`}
        className="grid gap-2 px-4 py-3 md:px-6"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(132px, 1fr))` }}
      >
        {steps.map((s, i) => {
          const href = s.kind === "filed" && s.state === "done" ? clientHref : null;
          const press = s.kind === "sign" ? () => onSigners(s.recipients) : s.kind === "copies" && (s.state === "current" || s.state === "done") ? onCopies : null;
          const inner = (
            <>
              <span className="flex items-center gap-2">
                <Mark step={s} n={i + 1} color={s.recipients.length === 1 ? colors[s.recipients[0]!] : undefined} />
                {i < steps.length - 1 ? <span aria-hidden className={clsx("h-0.5 flex-1 rounded-full", s.state === "done" ? "bg-ok-mark" : "bg-line")} /> : null}
              </span>
              <span className="block min-w-0">
                <span className={clsx("block truncate text-[13px] leading-[17px] font-medium", s.state === "current" && s.tone !== "ok" ? "text-cta-ink" : s.state === "skipped" ? "text-muted" : "text-ink", (href || press) && "group-hover:underline group-hover:underline-offset-2")}>
                  <span className="sr-only">{STATE[s.state]}: </span>
                  {s.label}
                </span>
                <span className={clsx("block truncate text-xs leading-4", s.state === "done" ? "text-muted" : DETAIL[s.tone])}>{s.detail}</span>
              </span>
            </>
          );
          const block = "group flex w-full min-w-0 flex-col gap-1.5 rounded-sm text-left";
          return (
            <li key={s.key} aria-current={s.state === "current" ? "step" : undefined} className="min-w-0" title={`${s.label}${s.names ? ` (${s.names})` : ""}: ${s.detail}`}>
              {href ? (
                <Link href={href} className={block}>
                  {inner}
                </Link>
              ) : press ? (
                <button type="button" onClick={press} className={block}>
                  {inner}
                </button>
              ) : (
                <div className={block}>{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** A step's mark: a tick once done, its number until then (in its signer's colour), and how it ended where it stopped. */
function Mark({ step: s, n, color }: { step: SigningStep; n: number; color: number | undefined }) {
  const base = "inline-flex size-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-semibold tabular-nums [&_svg]:size-3";
  if (s.state === "done")
    return (
      <span aria-hidden className={clsx(base, "bg-ok text-white")}>
        <Check strokeWidth={3} />
      </span>
    );
  if (s.state === "current")
    return (
      <span aria-hidden className={clsx(base, "text-white ring-4", s.tone === "ok" ? "bg-ok ring-ok-soft" : "bg-cta ring-cta-soft")}>
        {s.tone === "ok" ? <Check strokeWidth={3} /> : n}
      </span>
    );
  if (s.state === "stopped")
    return s.tone === "danger" ? (
      <span aria-hidden className={clsx(base, "bg-danger-fill text-white")}>
        <X strokeWidth={3} />
      </span>
    ) : s.tone === "warn" ? (
      <span aria-hidden className={clsx(base, "border border-warn-line bg-warn-soft text-warn")}>
        <Clock strokeWidth={2.5} />
      </span>
    ) : (
      <span aria-hidden className={clsx(base, "border border-line-strong bg-surface text-muted")}>
        <Ban strokeWidth={2.5} />
      </span>
    );
  if (s.state === "skipped") return <span aria-hidden className={clsx(base, "border border-dashed border-line-strong text-muted")}>{n}</span>;
  const c = color === undefined ? null : RECIPIENT_COLORS[color % RECIPIENT_COLORS.length]!;
  return (
    <span aria-hidden className={clsx(base, "border", !c && "border-line-strong bg-paper text-muted")} style={c ? { background: c.fill, borderColor: c.edge, color: c.ink } : undefined}>
      {n}
    </span>
  );
}
