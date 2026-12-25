"use client";

import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { siteButton } from "../buttons";
import { parts, POLICY_SIGNED, POLICY_START, POLICY_TITLE, policyHtml, policyRules, policyText, type Blank, type PolicyChoices } from "./policy";

const ASKS: { id: Blank; label: string; hint: string }[] = [
  { id: "firm", label: "Your firm", hint: "Hale & Ortiz LLP" },
  { id: "tool", label: "The tool you’ve chosen", hint: "Spector" },
  { id: "person", label: "Who hears about a mistake", hint: "Dana Hale" },
];
const CHOICES: { id: "letters" | "california" | "refused"; label: string; more: string }[] = [
  { id: "letters", label: "Our engagement letters mention AI", more: "One sentence in the letter saves a hard conversation later." },
  { id: "california", label: "We file in California courts", more: "Adds what a state law asks for from January 1, 2027." },
  { id: "refused", label: "Some clients have told us no", more: "Outside counsel guidelines sometimes do." },
];

function Words({ line, c }: { line: string; c: PolicyChoices }) {
  return parts(line, c).map((p, i) =>
    p.blank ? (
      <span key={i} className={clsx("field", !p.filled && "field-blank")}>
        {p.text}
      </span>
    ) : (
      p.text
    ),
  );
}

/** A policy that fills in as the reader answers. The page is a real one, short enough to read before signing it. */
export function PolicyBuilder() {
  const [c, setC] = useState<PolicyChoices>(POLICY_START);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const text = policyText(c);
    try {
      try {
        // With its headings, for Word or Docs. A browser that can't copies the words alone.
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([policyHtml(c)], { type: "text/html" }) })]);
      } catch {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard: the page is still there to select by hand.
    }
  }

  return (
    <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <form onSubmit={(e) => e.preventDefault()} className="flex flex-col lg:sticky lg:top-24 lg:self-start">
        {ASKS.map(({ id, label, hint }) => (
          <label key={id} className="mb-5 block text-[15px] font-medium text-ink">
            {label}
            <input
              value={c[id]}
              maxLength={60}
              autoComplete="off"
              placeholder={hint}
              onChange={(e) => setC({ ...c, [id]: e.target.value })}
              className="mt-1.5 block h-12 w-full rounded-md border border-line-strong bg-white px-3.5 text-[16px] font-normal text-ink placeholder:text-[#8a94a6] focus-visible:border-cta focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-cta"
            />
          </label>
        ))}
        <fieldset className="mt-1 border-t border-line-strong">
          <legend className="sr-only">What’s true of your firm</legend>
          {CHOICES.map(({ id, label, more }) => (
            <label key={id} className="flex cursor-pointer gap-3.5 border-b border-line-strong py-4">
              <input type="checkbox" checked={c[id]} onChange={(e) => setC({ ...c, [id]: e.target.checked })} className="mt-0.5 size-5 shrink-0 cursor-pointer accent-cta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta" />
              <span>
                <span className="block text-[16px] leading-6 font-medium text-ink">{label}</span>
                <span className="mt-0.5 block text-[14.5px] leading-[1.5] text-ink-2">{more}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="button" onClick={() => void copy()} className={siteButton("primary", "mt-7 gap-2 self-start")}>
          {copied ? <Check className="size-4.5" aria-hidden="true" /> : <Copy className="size-4.5" aria-hidden="true" />}
          <span aria-live="polite">{copied ? "Copied" : "Copy the policy"}</span>
        </button>
        <p className="mt-3 text-[14.5px] text-ink-2">Pastes into Word or Google Docs with its headings. What you type stays on this page.</p>
      </form>
      <article aria-label="Your AI policy" className="site-card rounded-md px-6 py-9 sm:px-14 sm:py-14">
        <h3 className="text-[25px] leading-[1.25] font-medium tracking-[-0.03em] text-balance text-ink sm:text-[30px]">
          <Words line={POLICY_TITLE} c={c} />
        </h3>
        <ol className="mt-7 border-t border-line">
          {policyRules(c).map(({ head, body }, i) => (
            <li key={head} className="grid gap-x-6 gap-y-1 border-b border-line py-[15px] sm:grid-cols-[150px_minmax(0,1fr)]">
              <span className="text-[16px] leading-[1.5] font-medium text-ink">
                {i + 1}. {head}
              </span>
              <span className="text-[16px] leading-[1.6] text-ink">
                <Words line={body} c={c} />
              </span>
            </li>
          ))}
        </ol>
        <p className="mt-7 text-[16px] text-ink">{POLICY_SIGNED}</p>
        <p aria-hidden="true" className="mt-9 flex gap-8 text-[14px] text-ink-2">
          <span className="flex-[2] border-t border-ink pt-1.5">Name</span>
          <span className="flex-1 border-t border-ink pt-1.5">Date</span>
        </p>
      </article>
    </div>
  );
}
