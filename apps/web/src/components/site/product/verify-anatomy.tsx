"use client";

import { clsx } from "clsx";
import { CircleAlert, CircleCheck, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/*
 * One citation from a brief, as large as the page allows, with each of the six checks tied to the words it reads.
 * The checks and their names are the product's own (packages/core run-view CHECK_LABELS).
 */
type CheckId = "exists" | "name" | "pin" | "quote" | "support" | "later";

const OK = { Icon: CircleCheck, mark: "text-ok-mark" } as const;
const BAD = { Icon: CircleAlert, mark: "text-danger-mark" } as const;

const CHECKS: { id: CheckId; label: string; does: string; found: string; tone: { Icon: LucideIcon; mark: string } }[] = [
  { id: "exists", label: "Case exists", does: "Looks up the reporter, volume and page among published opinions.", found: "One opinion begins at that page.", tone: OK },
  { id: "name", label: "Name, court and year", does: "Compares how you name the case, its court and its year with the record.", found: "All three match.", tone: OK },
  { id: "pin", label: "Pin cite", does: "Goes to the page you point to and looks for the passage there.", found: "The passage is on page 52.", tone: OK },
  { id: "quote", label: "Quote matches", does: "Reads your quotation against the opinion word by word, allowing for ellipses.", found: "One word differs: “sent” is “received” in the opinion.", tone: BAD },
  { id: "support", label: "Supports the point", does: "Reads the passage and asks whether it says what you say it does.", found: "It doesn’t. The court starts the clock when the letter arrives.", tone: BAD },
  { id: "later", label: "Later treatment", does: "Looks for later cases that overruled or questioned it.", found: "No sign of either. Spector can miss one, so run your citator too.", tone: OK },
];

/** The words one check reads, lit while that check is chosen. Later treatment is about the whole citation. */
function Part({ id, on, pick, children }: { id: CheckId; on: CheckId; pick: (id: CheckId) => void; children: ReactNode }) {
  const bad = CHECKS.find((c) => c.id === on)!.tone === BAD;
  return (
    <span
      onPointerEnter={(e) => e.pointerType === "mouse" && pick(id)}
      className={clsx(
        "rounded-[4px] box-decoration-clone py-0.5 transition-colors duration-200",
        on === id || on === "later" ? (bad ? "bg-[#fde3e7] text-[#8f1127] shadow-[0_0_0_4px_#fde3e7]" : "bg-[#dfe8ff] text-[#1739a8] shadow-[0_0_0_4px_#dfe8ff]") : "text-ink",
      )}
    >
      {children}
    </span>
  );
}

export function VerifyAnatomy() {
  const [on, setOn] = useState<CheckId>("quote");
  const current = CHECKS.find((c) => c.id === on)!;
  return (
    <section aria-labelledby="six-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="six-title" className={clsx(H2, "max-w-[16ch]")}>
            One citation, <Soft>six checks.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>A citation makes several promises at once. Spector tests each one separately and shows you what it read.</p>
        </div>

        <p className="mt-12 font-serif text-[27px] leading-[1.6] tracking-[-0.015em] sm:text-[38px] md:mt-16 lg:text-[46px] lg:leading-[1.55]">
          <Part id="support" on={on} pick={setOn}>Notice was given when the letter was mailed.</Part>{" "}
          <Part id="name" on={on} pick={setOn}>
            <i>Alder v. Westbrook</i>
          </Part>
          , <Part id="exists" on={on} pick={setOn}>212 N.E.3d 40</Part>, <Part id="pin" on={on} pick={setOn}>52</Part> <Part id="name" on={on} pick={setOn}>(Mass. App. Ct. 2021)</Part>{" "}
          <Part id="quote" on={on} pick={setOn}>(&ldquo;The notice period began on the day the tenant sent the letter.&rdquo;)</Part>
        </p>

        <div className="mt-10 border-t border-line-strong pt-6 md:mt-14">
          <ul aria-label="The six checks" className="flex flex-wrap gap-2">
            {CHECKS.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={on === c.id}
                  onClick={() => setOn(c.id)}
                  className={clsx(
                    "h-10 rounded-md px-4 text-[14.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                    on === c.id ? "bg-[#14284a] text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]",
                  )}
                >
                  {c.label}
                </button>
              </li>
            ))}
          </ul>
          <div aria-live="polite" className="mt-7 grid min-h-[92px] gap-x-14 gap-y-3 md:grid-cols-2">
            <p className="text-[18px] leading-[1.5] text-ink-2">{current.does}</p>
            <p className="flex items-start gap-3 text-[18px] leading-[1.5] font-medium text-ink">
              <current.tone.Icon className={clsx("mt-1 size-5 shrink-0", current.tone.mark)} aria-hidden="true" />
              {current.found}
            </p>
          </div>
        </div>
        <SampleNote>A sample citation. The cases on this page are fictional unless we say otherwise.</SampleNote>
      </Shell>
    </section>
  );
}
