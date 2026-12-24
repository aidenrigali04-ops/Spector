"use client";

import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { siteButton } from "../buttons";
import { PROMPTS } from "./lawyers-content";

/** Nine prompts, one to a practice. All nine are in the page; the chosen one shows, with what to check in the reply. */
export function PromptShelf() {
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy(i: number) {
    try {
      await navigator.clipboard.writeText(PROMPTS[i]!.prompt);
      setCopied(i);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 2000);
    } catch {
      // No clipboard: the prompt is still on the page to select by hand.
    }
  }

  return (
    <div className="site-card mt-10 grid overflow-hidden rounded-xl lg:grid-cols-[270px_minmax(0,1fr)]">
      <div role="tablist" aria-label="Practice" aria-orientation="vertical" className="flex gap-1 overflow-x-auto border-line p-3 [scrollbar-width:none] max-lg:border-b lg:flex-col lg:border-r lg:p-4">
        {PROMPTS.map((p, i) => (
          <button
            key={p.practice}
            type="button"
            role="tab"
            id={`prompt-tab-${i}`}
            aria-selected={i === at}
            aria-controls={`prompt-${i}`}
            tabIndex={i === at ? 0 : -1}
            onClick={() => setAt(i)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              e.preventDefault();
              const to = (i + step + PROMPTS.length) % PROMPTS.length;
              setAt(to);
              document.getElementById(`prompt-tab-${to}`)?.focus();
            }}
            className={clsx(
              "min-h-11 shrink-0 rounded-md px-4 text-left text-[15.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta",
              i === at ? "bg-[#14284a] text-white" : "text-ink-2 hover:bg-surface hover:text-ink",
            )}
          >
            {p.practice}
          </button>
        ))}
      </div>
      {PROMPTS.map((p, i) => (
        <div key={p.practice} id={`prompt-${i}`} role="tabpanel" aria-labelledby={`prompt-tab-${i}`} hidden={i !== at} className={clsx(i === at && "flex flex-col px-5 py-7 sm:px-11 sm:py-10 lg:min-h-[470px]")}>
          <blockquote className="max-w-[40ch] font-serif text-[21px] leading-[1.5] tracking-[-0.01em] text-ink sm:text-[26px] sm:leading-[1.46]">
            {p.prompt.split(/(\[[^\]]+\])/).map((part, j) =>
              part.startsWith("[") ? (
                <span key={j} className="field">
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          </blockquote>
          <button type="button" onClick={() => void copy(i)} className={siteButton("primary", "mt-8 gap-2 self-start")}>
            {copied === i ? <Check className="size-4.5" aria-hidden="true" /> : <Copy className="size-4.5" aria-hidden="true" />}
            <span aria-live="polite">{copied === i ? "Copied" : "Copy the prompt"}</span>
          </button>
          <p className="mt-auto max-w-[60ch] border-t border-line pt-5 text-[16px] leading-[1.6] text-ink-2 max-lg:mt-8">
            <b className="font-medium text-ink">Then check:</b> {p.check}
          </p>
        </div>
      ))}
    </div>
  );
}
