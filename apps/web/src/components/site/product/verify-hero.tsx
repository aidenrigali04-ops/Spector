"use client";

import { clsx } from "clsx";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Shell } from "../heading";
import { HeroScene } from "./scene";
import { H1, HERO_LEDE, HeroActions, Turn } from "./shell";
import {  } from "../links";

const SMALL = "font-serif text-[13px] leading-[1.75] text-[#5f6c80]";
const QUOTE = "my-4 font-serif text-[22px] leading-[1.42] tracking-[-0.01em] text-[#0f2036] sm:text-[27px]";

/** The path from the wrong word to the right one, measured from where the words really are on the page. */
function useJoin(deps: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const from = useRef<HTMLElement>(null);
  const to = useRef<HTMLElement>(null);
  const [path, setPath] = useState<{ d: string; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const b = el.getBoundingClientRect();
      const f = from.current?.getBoundingClientRect();
      const t = to.current?.getBoundingClientRect();
      // Side by side only: stacked on a phone, the two words are already one above the other.
      if (!f || !t || t.left < f.right) return setPath(null);
      const x1 = f.left + f.width / 2 - b.left;
      const x2 = t.left + t.width / 2 - b.left;
      const y1 = f.bottom - b.top + 3;
      const y2 = t.bottom - b.top + 3;
      const dip = Math.max(y1, y2) + 34;
      setPath({ d: `M${x1} ${y1} C ${x1} ${dip}, ${x2} ${dip}, ${x2} ${y2}`, w: b.width, h: b.height });
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    void document.fonts?.ready.then(measure);
    return () => seen.disconnect();
  }, [deps]);
  return { box, from, to, path };
}

/** The library, and on its floor the brief and the opinion, one word apart. */
export function VerifyHero() {
  const [fixed, setFixed] = useState(false);
  const { box, from, to, path } = useJoin(fixed);
  return (
    <section aria-labelledby="page-title" className="relative isolate overflow-hidden bg-white pb-10">
      <HeroScene name="verify" />
      <Shell className="pt-32 md:pt-36">
        <div className="mx-auto flex max-w-[860px] flex-col items-center text-center [text-shadow:0_1px_18px_rgb(6_40_150/0.45)]">
          <h1 id="page-title" className={H1}>
            Cite checking that reads the <Turn>opinion</Turn>
          </h1>
          <p className={clsx(HERO_LEDE, "mt-6 max-w-[35rem]")}>
            Spector opens every case in your brief and compares your words with the court&rsquo;s. It finds the case that doesn&rsquo;t exist, the wrong page, and the one wrong word.
          </p>
          <HeroActions className="mt-8" center sample="Open a sample case" sampleHref="/try" />
        </div>

        <div ref={box} className="relative mx-auto mt-14 max-w-[1120px] md:mt-16">
          <div className="facing grid gap-5 lg:grid-cols-2 lg:gap-14">
            <article className="paper px-6 py-7 sm:px-11 sm:py-10">
              <p className="flex justify-between font-serif text-[13px] text-[#5f6c80]">
                <span>Your reply brief</span> <span>Page 7</span>
              </p>
              <p className={clsx(SMALL, "mt-6 max-sm:hidden")}>
                Harbor Point counts sixty days from the date it opened the letter. That is not the rule. The statute asks when notice was given, and the court has said when that is:
              </p>
              <p className={QUOTE}>
                &ldquo;The notice period began on the day the tenant{" "}
                <mark ref={from} className={clsx("rounded-[4px] px-1 transition-colors", fixed ? "bg-[#dcf5e6] text-[#0d6b3a]" : "bg-[#fde3e7] text-[#b3152f]")}>{fixed ? "received" : "sent"}</mark> the letter.&rdquo;
              </p>
              <p className={clsx(SMALL, "lg:mt-9")}>
                <i>Alder v. Westbrook</i>, 212 N.E.3d 40, 52 (Mass. App. Ct. 2021).
              </p>
            </article>
            <article className="paper px-6 py-7 sm:px-11 sm:py-10">
              <p className="flex justify-between font-serif text-[13px] text-[#5f6c80]">
                <i>Alder v. Westbrook</i> <span>Page 52</span>
              </p>
              <p className={clsx(SMALL, "mt-6 max-sm:hidden")}>
                The landlord would have us start the clock at the postmark. We decline. A person cannot act on a notice that is still in the mail, and the lease says nothing to the contrary.
              </p>
              <p className={QUOTE}>
                &ldquo;The notice period began on the day the tenant <mark ref={to} className="rounded-[4px] bg-[#dcf5e6] px-1 text-[#0d6b3a]">received</mark> the letter.&rdquo;
              </p>
              <p className={clsx(SMALL, "lg:mt-9")}>We therefore vacate the judgment and remand for a finding on that date.</p>
            </article>
          </div>
          {path ? (
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-visible" width={path.w} height={path.h}>
              <path key={fixed ? "ok" : "off"} d={path.d} pathLength={1} className="join" fill="none" strokeWidth={2.5} strokeLinecap="round" stroke={fixed ? "#16a05a" : "#e0304c"} />
            </svg>
          ) : null}
        </div>

        <div aria-live="polite" className="mx-auto mt-6 flex max-w-[1120px] flex-col gap-4 text-[15.5px] text-[#0f2036] sm:flex-row sm:items-center sm:justify-between lg:px-11">
          <p className="flex items-start gap-3">
            {fixed ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-ok-mark" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-5 shrink-0 text-danger-mark" aria-hidden="true" />}
            {fixed ? (
              <span>
                <b className="font-semibold">The quotation matches.</b> Now the sentence above it needs another look: the opinion helps the landlord.
              </span>
            ) : (
              <span>
                <b className="font-semibold">One word differs.</b> You wrote &ldquo;sent&rdquo;. The opinion says &ldquo;received&rdquo;, and that changes who wins.
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => setFixed((f) => !f)}
            className={clsx(
              "h-11 shrink-0 rounded-md px-5 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
              fixed ? "site-lift bg-white text-[#0f2036]" : "site-blue text-white",
            )}
          >
            {fixed ? "Put it back" : "Use the opinion’s word"}
          </button>
        </div>
      </Shell>
    </section>
  );
}
