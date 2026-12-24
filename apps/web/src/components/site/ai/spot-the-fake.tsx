"use client";

import { clsx } from "clsx";
import Link from "next/link";
import { useRef, useState } from "react";
import { ResultBadge } from "@/components/results/result-badge";
import { MATA_ORDER, QUIZ } from "./lawyers-content";

const link = "font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta";

/** Three citations that all look right. The reader picks the invented one, and each then shows what a check would find. */
export function SpotTheFake() {
  const [picked, setPicked] = useState<number | null>(null);
  const told = useRef<HTMLParagraphElement>(null);
  const done = picked !== null;
  const right = done && !QUIZ[picked]!.real;

  return (
    <div className="stage-panel">
      <div className="border-b border-line px-5 py-6 sm:px-10 sm:py-8">
        <p ref={told} tabIndex={-1} aria-live="polite" className="max-w-[34ch] text-[24px] leading-[1.2] font-medium tracking-[-0.03em] text-ink outline-none sm:text-[30px]">
          {!done ? "One of these was filed in federal court, and it doesn’t exist. Which one?" : right ? "You found it. It looks as real as the other two." : "That one’s real. The made-up case is Varghese."}
        </p>
      </div>
      <ul className="grid lg:grid-cols-3">
        {QUIZ.map((c, i) => (
          <li key={c.name} className={clsx("flex flex-col border-line px-5 py-7 sm:px-10 lg:py-9", i > 0 && "border-t lg:border-t-0 lg:border-l", done && !c.real && "bg-[#f3f7ff]")}>
            <p className="text-[21px] leading-[1.25] font-medium tracking-[-0.028em] text-ink">{c.name}</p>
            <p className="mt-1.5 text-[16px] text-ink-2">{c.cite}</p>
            <p className="mt-5 font-serif text-[17px] leading-[1.5] text-ink-2">{c.point}</p>
            <div className="mt-auto pt-7">
              {done ? (
                <div className="took min-h-[126px] border-t border-line pt-5">
                  <ResultBadge status={c.real ? { kind: "verified", word: "Verified" } : { kind: "not_found", word: "Not found" }} />
                  <p className="mt-2.5 text-[15px] leading-[1.55] text-ink">
                    {c.found}{" "}
                    {c.href ? (
                      <a href={c.href} className={link}>
                        Read it
                      </a>
                    ) : null}
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setPicked(i);
                    told.current?.focus({ preventScroll: true });
                  }}
                  aria-label={`This one’s made up: ${c.name}`}
                  className="min-h-12 w-full rounded-md bg-surface text-[16px] font-medium text-ink transition-colors hover:bg-[#14284a] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
                >
                  This one’s made up
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="border-t border-line bg-[#f6f9fe] px-5 py-6 text-[16px] leading-[1.6] text-ink sm:px-10">
        {done ? (
          <p className="took max-w-[92ch]">
            One of the lawyers asked ChatGPT if the case was real, and was told it was. In June 2023 the court <a href={MATA_ORDER} className={link}>ordered both lawyers and their firm to pay $5,000</a>. Spector looks up every case it names and every case you give it, and says when one isn&rsquo;t there.{" "}
            <Link href="/product/verify" className={link}>
              See the six checks
            </Link>
          </p>
        ) : (
          <p className="text-ink-2">Each is written the way a real citation is. That&rsquo;s the trouble with them.</p>
        )}
      </div>
    </div>
  );
}
