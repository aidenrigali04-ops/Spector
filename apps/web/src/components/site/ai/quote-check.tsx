"use client";

import { clsx } from "clsx";
import { useId, useState } from "react";
import { ResultBadge } from "@/components/results/result-badge";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { changed, NOTICE_CLAUSE, verdictOn, type QuoteVerdict } from "./contract-samples";

const TRIES: { label: string; quote: string }[] = [
  { label: "Quote it exactly", quote: NOTICE_CLAUSE },
  { label: "Get a number wrong", quote: NOTICE_CLAUSE.replace("five", "thirty") },
  { label: "Quote two words", quote: "written notice" },
];
const SAYS: Record<QuoteVerdict, string> = {
  matches: "Every word is in the lease, in this order. You’d see the point as Verified, and pressing it would open the lease here.",
  absent: "The lease doesn’t say this. The quote is thrown out before you see the answer, and the point is marked “Not from the record”.",
  short: "Too short to prove anything, so it’s thrown out as well. A quote needs at least four words.",
};

/** A quote the reader can tamper with, held to the lease as they type: the check every document quote goes through. */
export function QuoteCheck({ lease }: { lease: string }) {
  const [quote, setQuote] = useState(TRIES[1]!.quote);
  const id = useId();
  const verdict = verdictOn(quote, lease);
  return (
    <section aria-labelledby="quote-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="quote-title" className={clsx(H2, "max-w-[14ch]")}>
            A made-up quote <Soft>can&rsquo;t get through.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Before you see an answer, ordinary code looks for each quote in your contract, word for word. No AI is asked. Change the quote below and see what happens to it.</p>
        </div>
        <div className="site-card mt-10 overflow-hidden rounded-xl">
          <div className="px-5 pt-6 sm:px-10 sm:pt-9">
            <label htmlFor={id} className="text-[15px] text-ink-2">
              What the AI says the lease says
            </label>
            <textarea
              id={id}
              value={quote}
              rows={2}
              spellCheck={false}
              onChange={(e) => setQuote(e.target.value.slice(0, 240))}
              className="field-sizing-content mt-3 block min-h-[2.7em] w-full resize-none border-b-2 border-line-strong bg-transparent pb-5 font-serif text-[24px] leading-[1.32] tracking-[-0.015em] text-ink outline-none focus:border-cta sm:text-[38px]"
            />
            <div className="flex flex-wrap gap-2 py-5">
              {TRIES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  aria-pressed={quote === t.quote}
                  onClick={() => setQuote(t.quote)}
                  className={clsx(
                    "min-h-11 rounded-md px-4 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    quote === t.quote ? "bg-[#14284a] text-white" : "bg-surface text-ink hover:bg-[#e6ecf6]",
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-x-14 gap-y-7 border-t border-line bg-[#f6f9fe] px-5 py-7 sm:px-10 sm:py-9 md:grid-cols-2">
            <div aria-live="polite">
              <p className="text-[15px] text-ink-2">What you&rsquo;d see</p>
              <p className="mt-3 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-[17px] text-ink">
                {verdict === "matches" ? (
                  <>
                    <ResultBadge status={{ kind: "verified", word: "Verified" }} /> Quote matches
                  </>
                ) : (
                  <span className="font-medium">Not from the record</span>
                )}
              </p>
              <p className="mt-3 max-w-[46ch] text-[15.5px] leading-[1.6] text-ink-2">{SAYS[verdict]}</p>
            </div>
            <div>
              <p className="text-[15px] text-ink-2">What Section 8 says</p>
              <p className="mt-3 max-w-[46ch] font-serif text-[19px] leading-[1.55] text-ink">
                {(verdict === "absent" ? changed(NOTICE_CLAUSE, quote) : [{ words: NOTICE_CLAUSE, same: true }]).map((r, i) => (
                  <span key={i}>
                    {i ? " " : null}
                    {r.same ? r.words : <mark className="rounded-xs bg-warn-soft px-0.5 text-ink shadow-[0_0_0_1px_var(--warn-line)]">{r.words}</mark>}
                  </span>
                ))}
              </p>
            </div>
          </div>
        </div>
        <p className="mt-6 max-w-[68ch] text-[16px] leading-[1.65] text-ink-2">
          <b className="font-medium text-ink">What this doesn&rsquo;t catch:</b> a clause that&rsquo;s quoted correctly and read wrongly. That&rsquo;s why each point opens the words themselves.
        </p>
      </Shell>
    </section>
  );
}
