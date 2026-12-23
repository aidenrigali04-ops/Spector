"use client";

import { clsx } from "clsx";
import { useState } from "react";
import { ChatAnswerCard } from "@/components/results/chat-answer-card";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { CLAUSE_ASKS } from "./letter-sample";

/** A clause written on request, carrying the label the app gives such an answer, with what to check before it's used. */
export function ClauseAsk() {
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState(false);
  const { clause, check } = CLAUSE_ASKS[at]!;
  return (
    <section aria-labelledby="clause-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="clause-title" className={clsx(H2, "max-w-[14ch]")}>
            Ask for the clause <Soft>you don&rsquo;t have.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Say what it&rsquo;s for and who you act for. Spector writes it, and tells you plainly that new wording like this hasn&rsquo;t been checked against anything.</p>
        </div>
        <div className="mt-10 grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <ul className="border-t border-line-strong">
            {CLAUSE_ASKS.map((c, i) => (
              <li key={c.ask} className="border-b border-line-strong">
                <button
                  type="button"
                  aria-pressed={i === at}
                  onClick={() => {
                    setAt(i);
                    setCopied(false);
                  }}
                  className={clsx(
                    "block w-full rounded-sm py-5 text-left text-[19px] leading-[1.35] font-medium tracking-[-0.02em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    i === at ? "text-cta-ink" : "text-ink-2 hover:text-ink",
                  )}
                >
                  {c.ask}
                </button>
              </li>
            ))}
          </ul>
          <div className="site-card overflow-hidden rounded-xl">
            <div aria-live="polite" className="px-5 py-7 sm:px-10 sm:py-9 lg:min-h-[330px]">
              <ChatAnswerCard answer={{ kind: "general", text: clause, general: true, citations: [], quotes: [] }} sources={{}} final />
              <button
                type="button"
                onClick={() => void navigator.clipboard.writeText(clause).then(() => setCopied(true), () => setCopied(false))}
                className="tap-target mt-5 rounded-sm text-[14.5px] font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
              >
                {copied ? "Copied" : "Copy the clause"}
              </button>
            </div>
            <div className="border-t border-line bg-[#f6f9fe] px-5 py-7 sm:px-10 sm:py-8">
              <h3 className="text-[15px] text-ink-2">Before it goes in</h3>
              <ol className="mt-4 grid gap-x-8 gap-y-5 text-[15.5px] leading-[1.5] text-ink md:grid-cols-3">
                {check.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </Shell>
    </section>
  );
}
