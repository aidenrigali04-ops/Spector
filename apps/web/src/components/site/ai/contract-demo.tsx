"use client";

import type { DocJSON } from "@spector/core/docs";
import { clsx } from "clsx";
import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { PreviewContext, usePreviewState } from "@/components/shell/preview-state";
import { DocView } from "@/components/try/doc-view";
import type { SourceState } from "@/lib/chat-turns";
import { scrollWithin } from "@/lib/scroll-within";
import { CONTRACTS, quotesIn } from "./contract-samples";

const CHECKED: SourceState = { citation: null, quote: "exact" };
/** How long the contract rests on each passage while its quote is checked. */
const STEP = 620;

/**
 * A contract on the left and what Spector says about it on the right, in the app's own answer card. Picking a contract
 * plays the checks: each quote is found in the contract, then marked. Pressing a source goes back to its words.
 */
export function ContractDemo({ docs }: { docs: Record<string, DocJSON> }) {
  const [at, setAt] = useState(0);
  const sample = CONTRACTS[at]!;
  const quotes = quotesIn(sample.answer);
  /** How many quotes have been checked. The page arrives with all of them done. */
  const [done, setDone] = useState(quotes.length);
  const [mark, setMark] = useState<string | null>(quotes[0]!.quote);
  const page = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const preview = usePreviewState("document");

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollWithin(page.current?.querySelector<HTMLElement>("[data-passage]"), { block: "center", behavior: still ? "auto" : "smooth" });
  }, [mark, at]);

  function play(index: number) {
    clearTimeout(timer.current);
    const next = quotesIn(CONTRACTS[index]!.answer);
    setAt(index);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMark(next[0]!.quote);
      setDone(next.length);
      return;
    }
    const step = (i: number) => {
      setDone(i);
      setMark(next[Math.min(i, next.length - 1)]!.quote);
      if (i < next.length) timer.current = setTimeout(() => step(i + 1), STEP);
    };
    step(0);
  }

  const final = done >= quotes.length;
  return (
    <div className="stage-panel">
      <div role="tablist" aria-label="Sample contracts" className="flex gap-5 overflow-x-auto border-b border-line px-5 [scrollbar-width:none] sm:gap-8 sm:px-8">
        {CONTRACTS.map((c, i) => (
          <button
            key={c.doc}
            type="button"
            role="tab"
            id={`contract-tab-${i}`}
            aria-selected={i === at}
            aria-controls="contract-panel"
            tabIndex={i === at ? 0 : -1}
            onClick={() => play(i)}
            onKeyDown={(e) => {
              const to = e.key === "ArrowRight" ? (i + 1) % CONTRACTS.length : e.key === "ArrowLeft" ? (i + CONTRACTS.length - 1) % CONTRACTS.length : -1;
              if (to < 0) return;
              e.preventDefault();
              play(to);
              document.getElementById(`contract-tab-${to}`)?.focus();
            }}
            className={clsx(
              "-mb-px h-[54px] shrink-0 border-b-2 text-[14px] font-medium sm:text-[15px] transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-cta",
              i === at ? "border-cta text-ink" : "border-transparent text-ink-2 hover:text-ink",
            )}
          >
            {c.tab}
          </button>
        ))}
      </div>
      <div id="contract-panel" role="tabpanel" aria-labelledby={`contract-tab-${at}`} className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.04fr)]">
        {/* The contract keeps the answer's height on a wide screen, and stays in view above it on a phone. */}
        <div className="relative z-[1] bg-[#eef2f9] max-lg:sticky max-lg:top-[60px] max-lg:h-[230px] max-lg:shadow-[0_10px_20px_-14px_rgb(16_34_54/0.5)]">
          <div ref={page} tabIndex={0} role="region" aria-label={sample.title} className="absolute inset-0 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta">
            <div className="ai-doc mx-auto min-h-full max-w-[540px] bg-white px-6 py-7 shadow-[0_0_0_1px_rgb(16_34_54/0.05)] sm:px-11 sm:py-11 lg:my-7">
              <DocView body={docs[sample.doc]!} mark={mark} className="text-[14.5px]" />
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col px-5 pt-6 pb-5 sm:px-9 sm:pt-8 lg:min-h-[660px]">
          <p className="mb-6 ml-auto max-w-[88%] rounded-xl bg-surface px-4 py-2.5 text-[15px] text-ink">{sample.ask}</p>
          <PreviewContext.Provider value={preview}>
            <ChatAnswerCard
              answer={sample.answer}
              sources={Object.fromEntries(quotes.slice(0, done).map(({ key }) => [key, CHECKED]))}
              final={final}
              onOpenQuote={(quote) => {
                clearTimeout(timer.current);
                setDone(quotes.length);
                setMark(quote);
              }}
            />
          </PreviewContext.Provider>
          <p className="mt-auto flex flex-wrap items-center justify-between gap-x-6 gap-y-2 pt-6 text-[13px] text-muted">
            <span>The parties are fictional, and the answers were written ahead of time.</span>
            <button
              type="button"
              onClick={() => play(at)}
              className="tap-target inline-flex items-center gap-1.5 rounded-sm font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" /> Watch it check the quotes
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
