"use client";

import { clsx } from "clsx";
import { Check, Minus } from "lucide-react";
import { useState } from "react";
import { Face } from "../frame";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- One table, five seats ---------- */

type Can = "yes" | "no";
const THINGS = ["Open the Ellis matter", "Log time and expenses", "Read counsel’s notes", "See the invoices", "Approve the invoice"];
const SEATS: { name: string; first: string; initials: string; tint: "navy" | "blue" | "pale" | "grey"; role: string; line: string; can: Can[] }[] = [
  { name: "Dana Hale", first: "Dana", initials: "DH", tint: "navy", role: "Partner", line: "Dana leads the matter, so the invoice waits for Dana.", can: ["yes", "yes", "yes", "yes", "yes"] },
  { name: "Priya Shah", first: "Priya", initials: "PS", tint: "blue", role: "Associate", line: "Priya works the case and sees the strategy. Approving the bill is up to the lead.", can: ["yes", "yes", "yes", "yes", "no"] },
  { name: "Lee Moran", first: "Lee", initials: "LM", tint: "pale", role: "Paralegal", line: "Lee can log a discovery response or an offer. Counsel’s notes and the firm’s billing stay out of view.", can: ["yes", "yes", "no", "no", "no"] },
  { name: "Sam Okoye", first: "Sam", initials: "SO", tint: "pale", role: "Billing", line: "Sam prepares every invoice, and a lawyer approves it.", can: ["yes", "yes", "no", "yes", "no"] },
  { name: "Theo Brandt", first: "Theo", initials: "TB", tint: "grey", role: "Associate, walled off", line: "Theo used to work for the other side. For Theo, this matter doesn’t exist.", can: ["no", "no", "no", "no", "no"] },
];

export function TheTable() {
  const [at, setAt] = useState(2);
  const s = SEATS[at]!;
  return (
    <section aria-labelledby="table-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="table-title" className={clsx(H2, "max-w-[15ch]")}>
            Same table. <Soft>Different papers in front of each.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[42ch] lg:pb-1")}>Everyone works on one matter, and each person&rsquo;s role decides what they see of it. Take a seat.</p>
        </div>
        <div className="mt-12 md:mt-16">
          <div role="group" aria-label="Whose seat" className="grid grid-cols-5 gap-1.5 px-1 sm:gap-6 sm:px-10">
            {SEATS.map((x, i) => (
              <button
                key={x.name}
                type="button"
                aria-pressed={i === at}
                onClick={() => setAt(i)}
                className={clsx("flex flex-col items-center gap-2 rounded-t-lg pt-4 pb-4 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta", i === at ? "bg-white" : "hover:bg-white/60")}
              >
                <Face initials={x.initials} tint={x.tint} className="size-12! text-[14px]! sm:size-16! sm:text-[19px]!" />
                <span className={clsx("text-[15px] font-medium sm:text-[18px]", i === at ? "text-ink" : "text-muted")}>{x.first}</span>
              </button>
            ))}
          </div>
          {/* The table's edge. */}
          <div className="relative z-10 rounded-md bg-white px-5 py-9 shadow-[0_14px_0_-1px_#dbe4f3,0_60px_80px_-40px_rgb(10_34_120/0.45)] sm:px-14 sm:py-12">
            <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,6fr)]">
              <div aria-live="polite">
                <p className="text-[30px] leading-tight font-medium tracking-[-0.04em] text-ink sm:text-[38px]">{s.name}</p>
                <p className="mt-1 text-[16px] text-cta-ink">{s.role}</p>
                <p className="mt-5 max-w-[36ch] text-[16.5px] leading-7 text-ink-2">{s.line}</p>
              </div>
              <ul className="border-t border-line-strong">
                {THINGS.map((t, i) => {
                  const ok = s.can[i] === "yes";
                  return (
                    <li key={t} className={clsx("flex items-center justify-between gap-4 border-b border-line-strong py-3.5 text-[18px] tracking-[-0.02em]", ok ? "text-ink" : "text-muted")}>
                      {t}
                      <span className={clsx("flex items-center gap-1.5 text-[15px] tracking-normal", ok ? "font-medium text-cta-ink" : "")}>
                        {ok ? <Check className="size-4.5" aria-hidden="true" /> : <Minus className="size-4.5" aria-hidden="true" />}
                        {ok ? "Yes" : "No"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
        <SampleNote className="mt-9!">A sample firm. Everyone here is fictional.</SampleNote>
      </Shell>
    </section>
  );
}
