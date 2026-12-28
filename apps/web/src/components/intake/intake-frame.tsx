"use client";

import { clsx } from "clsx";
import { useEffect, useRef, type ReactNode } from "react";
import type { PortalFirm } from "@/server/portal/client";
import { FirmTheme } from "../portal/firm-page";
import { EDGES, FirmName, PortalFooter } from "../portal/portal-frame";

/*
 * What every step of the intake form stands in, in the firm's colour: the firm, how far along they are, what this step
 * asks, and a card over the end of the colour with the step itself.
 */

/** The questions, then a time to talk. */
export const STEPS = 4;
const WIDTH = "mx-auto w-full max-w-[820px]";

export function IntakeFrame({
  firm,
  step,
  of = STEPS,
  eyebrow = step ? `Step ${step} of ${of}` : "All done",
  at,
  arrived,
  title,
  said,
  children,
}: {
  firm: PortalFirm;
  /** From 1, or null once there's nothing left to do. */
  step: number | null;
  of?: number;
  /** Said beside the firm's name instead of how far along they are; null for nothing. */
  eyebrow?: string | null;
  /** Which page of the form this is: the reader is brought to its top as it changes. */
  at: string;
  /** They came here from another step, not by opening the form. */
  arrived: boolean;
  title: string;
  said: ReactNode;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!arrived) return;
    heading.current?.closest(".scroll-quiet")?.scrollTo?.(0, 0);
    // A keyboard or a screen reader starts at what this step asks.
    heading.current?.focus({ preventScroll: true });
  }, [at, arrived]);
  return (
    <FirmTheme brand={firm}>
      <header className={clsx("bg-[var(--brand)] pb-[124px] text-[var(--brand-on)]", EDGES)}>
        <div className={WIDTH}>
          <div className="flex min-h-[76px] items-center justify-between gap-4 py-2">
            <FirmName firm={firm} className="line-clamp-2 min-w-0 text-lg leading-tight sm:text-xl" />
            {eyebrow ? <p className="shrink-0">{eyebrow}</p> : null}
          </div>
          <div aria-hidden className={clsx("flex gap-1.5", eyebrow === null && "invisible")}>
            {Array.from({ length: of }, (_, i) => (
              <span key={i} className={clsx("h-[5px] flex-1 rounded-full bg-[var(--brand-on)]", i < (step ?? of) ? null : "opacity-30")} />
            ))}
          </div>
          <h1 ref={heading} tabIndex={-1} className="mt-9 text-[clamp(32px,4.2vw,46px)] leading-[1.08] font-semibold tracking-[-0.02em] text-balance break-words outline-none md:mt-11">
            {title}
          </h1>
          <p className="mt-3 max-w-[56ch] text-lg leading-normal text-pretty break-words">{said}</p>
        </div>
      </header>
      <main className={clsx("relative flex-1 pb-16", EDGES)}>
        <div className={clsx(WIDTH, "-mt-[84px] rounded-lg bg-white p-5 shadow-[0_1px_2px_rgb(14_20_34/0.08),0_18px_40px_-18px_rgb(14_20_34/0.28)] sm:p-8 md:p-10")}>{children}</div>
      </main>
      <PortalFooter firm={firm} className={clsx("border-t border-[#dfe3ea] pt-6 pb-8", EDGES)} width={WIDTH} />
    </FirmTheme>
  );
}

/** Something to pick, one of a few: large enough for a thumb, and filled in the firm's tint once it's picked. */
export const PICK =
  "rounded-md border-2 border-[#cfd4dc] bg-white font-semibold hover:border-[#8a93a3] outline-offset-2 outline-[var(--brand-soft-text)] focus-visible:outline-2 aria-pressed:border-[var(--brand)] aria-pressed:bg-[var(--brand-soft)] has-checked:border-[var(--brand)] has-checked:bg-[var(--brand-soft)] has-focus-visible:outline-2";
