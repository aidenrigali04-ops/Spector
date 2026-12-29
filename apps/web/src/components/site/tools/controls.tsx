"use client";

import { clsx } from "clsx";
import { useId, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { fits, LIMITS } from "./hours";

/** A number that can be typed. What's half typed stays in the box until it makes sense. */
export function NumberBox({ kind, value, onChange, label, before, after, className }: { kind: "target" | "rate"; value: number; onChange: (n: number) => void; label: string; before?: string; after?: string; className?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const bad = draft !== null && !fits(kind, Number.parseFloat(draft));
  const { min, max } = LIMITS[kind];
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-[15px] font-medium text-ink">
        {label}
      </label>
      <span className={clsx("mt-1.5 flex h-13 items-baseline gap-1 rounded-md border bg-white px-3.5 leading-[50px] focus-within:outline-2 focus-within:outline-offset-1", bad ? "border-danger focus-within:outline-danger" : "border-line-strong focus-within:border-cta focus-within:outline-cta")}>
        {before ? <span className="text-[18px] text-ink-2">{before}</span> : null}
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={draft ?? value.toLocaleString("en-US")}
          aria-invalid={bad}
          aria-describedby={bad ? `${id}-bad` : undefined}
          onFocus={(e) => {
            if (draft !== null) return;
            const box = e.currentTarget;
            const plain = String(value);
            // Without its comma, and selected in the same moment: what's typed next takes its place, however soon.
            flushSync(() => setDraft(plain));
            box.select();
            // A press sets the caret after this, so it's selected once more, unless something has been typed.
            requestAnimationFrame(() => {
              if (box.value === plain) box.select();
            });
          }}
          onChange={(e) => {
            const typed = e.target.value.replace(/[^\d]/g, "").slice(0, 5);
            // Left before the page was awake, and typed again for them now (KeepsEarly): it's done with, as on leaving it.
            setDraft(e.target === document.activeElement ? typed : null);
            const n = Number.parseFloat(typed);
            if (fits(kind, n)) onChange(n);
          }}
          onBlur={() => setDraft(null)}
          className="min-w-0 flex-1 bg-transparent text-[22px] font-medium tracking-[-0.03em] text-ink tabular-nums outline-none"
        />
        {after ? <span className="text-[15px] text-ink-2">{after}</span> : null}
      </span>
      {bad ? (
        <span id={`${id}-bad`} className="mt-1.5 block text-[14px] text-danger">
          Between {min.toLocaleString("en-US")} and {max.toLocaleString("en-US")}.
        </span>
      ) : null}
    </div>
  );
}

/** A slider with its value beside its name. */
export function Slide({ kind, value, onChange, label, says, hint, className }: { kind: "off" | "share" | "keep"; value: number; onChange: (n: number) => void; label: string; says: string; hint?: ReactNode; className?: string }) {
  const id = useId();
  const { min, max, step } = LIMITS[kind];
  return (
    <div className={className}>
      <p className="flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="text-[15px] font-medium text-ink">
          {label}
        </label>
        <output htmlFor={id} className="shrink-0 text-[18px] font-medium tracking-[-0.025em] text-ink tabular-nums">
          {says}
        </output>
      </p>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={says} aria-describedby={hint ? `${id}-hint` : undefined} onChange={(e) => onChange(Number(e.target.value))} className="scrub mt-1" />
      {hint ? (
        <p id={`${id}-hint`} className="mt-0.5 text-[14px] leading-[1.5] text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
