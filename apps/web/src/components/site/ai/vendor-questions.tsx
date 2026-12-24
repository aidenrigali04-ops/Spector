"use client";

import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { siteButton } from "../buttons";

export interface VendorQuestion {
  q: string;
  /** Our answer in a word or two, then the rest of it. */
  short: string;
  more: ReactNode;
  /** Something we don't have. */
  notYet?: boolean;
}

/** The questions, answered by us first. The button copies them with room for someone else's answers. */
export function VendorQuestions({ questions }: { questions: VendorQuestion[] }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(questions.map(({ q }, i) => `${i + 1}. ${q}\n\n`).join("\n"));
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard: they can still be selected by hand.
    }
  }
  return (
    <>
      <div className="mt-10 hidden grid-cols-2 gap-x-14 border-b-2 border-[#14284a] pb-3 text-[15px] text-ink md:grid" aria-hidden="true">
        <span>Ask them</span>
        <span className="text-cta-ink">What we say</span>
      </div>
      <dl className="max-md:mt-9 max-md:border-t max-md:border-line-strong">
        {questions.map(({ q, short, more, notYet }) => (
          <div key={q} className="grid gap-x-14 gap-y-2 border-b border-line-strong py-5 md:grid-cols-2 md:py-[22px]">
            <dt className="max-w-[34ch] text-[19px] leading-[1.35] font-medium tracking-[-0.022em] text-ink md:text-[21px]">{q}</dt>
            <dd className="max-w-[54ch] text-[16px] leading-[1.6] text-ink-2">
              <b className={clsx("font-medium", notYet ? "text-warn" : "text-cta-ink")}>{short}</b> {more}
            </dd>
          </div>
        ))}
      </dl>
      <button type="button" onClick={() => void copy()} className={siteButton("primary", "mt-8 gap-2")}>
        {copied ? <Check className="size-4.5" aria-hidden="true" /> : <Copy className="size-4.5" aria-hidden="true" />}
        <span aria-live="polite">{copied ? "Copied" : "Copy the questions"}</span>
      </button>
    </>
  );
}
