"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { ResultBadge } from "@/components/results/result-badge";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { SCAN } from "./records-sample";

type Step = "asked" | "matches" | "differs" | "corrected";

/**
 * A page that scanned badly, beside the text read from it, with the app's own question: does it match? The two differ by
 * one digit, so a reader who says yes is told what they missed.
 */
export function PageCheck() {
  const [step, setStep] = useState<Step>("asked");
  const wrong = step !== "corrected";
  const button = "min-h-11 rounded-md px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta";
  return (
    <section id="page-check" aria-labelledby="check-title" className={clsx("scroll-mt-10", SECTION_Y)}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="check-title" className={clsx(H2, "max-w-[15ch]")}>
            A page it can&rsquo;t read well <Soft>waits for you.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Faxes and old scans turn into the wrong words. So a quote from a page like that stays at Needs review until a person holds it up against the picture. Try this one.</p>
        </div>
        <div className="site-card mt-10 grid overflow-hidden rounded-xl lg:grid-cols-2">
          <figure className="scan-desk flex flex-col p-5 sm:p-9">
            <figcaption className="text-[15px] text-ink-2">The page</figcaption>
            <div className="scan mt-4" role="img" aria-label={`A faint, crooked scan of an MRI report. It reads: ${SCAN.before}${SCAN.image}${SCAN.after}`}>
              <p className="scan-head">COASTAL IMAGING CENTER</p>
              <p>MRI LUMBAR SPINE W/O CONTRAST</p>
              <p className="mt-4">
                IMPRESSION: {SCAN.before}
                <span className={clsx("scan-size", (step === "matches" || step === "differs") && "scan-size-now")}>{SCAN.image}</span>
                {SCAN.after} No fracture.
              </p>
              <p className="mt-4">Electronically signed 03/11</p>
            </div>
          </figure>
          <div className="flex flex-col border-t border-line px-5 py-7 sm:p-9 lg:border-t-0 lg:border-l">
            <p className="flex flex-wrap items-center justify-between gap-3 text-[15px] text-ink-2">
              The text Spector read <ResultBadge status={{ kind: "review", word: "Needs review" }} />
            </p>
            <p className="mt-4 font-serif text-[22px] leading-[1.45] text-ink sm:text-[25px]">
              {SCAN.before}
              <b className={clsx("rounded-xs px-1 font-normal whitespace-nowrap", wrong ? "bg-warn-soft shadow-[0_0_0_1px_var(--warn-line)]" : "bg-[#e3ecff]")}>{wrong ? SCAN.read : SCAN.image}</b>
              {SCAN.after}
            </p>
            <div className="mt-7 border-t border-line pt-6">
              <h3 className="text-[17px] font-medium tracking-[-0.02em] text-ink">Does the text match the page?</h3>
              <div className="mt-4 flex flex-wrap gap-2.5">
                {step === "differs" ? (
                  <button type="button" onClick={() => setStep("corrected")} className={siteButton("primary")}>
                    Change {SCAN.read} to {SCAN.image}
                  </button>
                ) : step === "corrected" ? (
                  <button type="button" onClick={() => setStep("asked")} className={clsx(button, "bg-surface text-ink hover:bg-[#e6ecf6]")}>
                    Start over
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => setStep("matches")} className={clsx(button, "bg-surface text-ink hover:bg-[#e6ecf6]")}>
                      It matches
                    </button>
                    <button type="button" onClick={() => setStep("differs")} className={clsx(button, "bg-surface text-ink hover:bg-[#e6ecf6]")}>
                      It differs
                    </button>
                  </>
                )}
              </div>
              <p role="status" className="mt-4 min-h-[4.8em] max-w-[48ch] text-[15.5px] leading-[1.6] text-ink-2">
                {step === "asked" ? "Your answer is kept with your name, for this version of the text." : null}
                {step === "matches" ? "Look at the size again. The page says 3 millimeters and the text says 8." : null}
                {step === "differs" ? "You caught it. The page says 3 millimeters. A herniation of 8 would have gone into your demand letter." : null}
                {step === "corrected" ? "Saved, and the earlier text is kept. The answer that said 8 millimeters goes back to Needs review, so nobody relies on it." : null}
              </p>
            </div>
          </div>
        </div>
      </Shell>
    </section>
  );
}
