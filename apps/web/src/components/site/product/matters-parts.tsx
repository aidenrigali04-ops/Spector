"use client";

import { clsx } from "clsx";
import { FileText } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- One matter's drawer: pull a folder forward ---------- */

type Row = [string, string, string?];
const FOLDERS: { id: string; name: string; line: string; rows: Row[]; tint: string }[] = [
  {
    id: "people",
    name: "People",
    line: "Who’s in this, and which side they’re on.",
    tint: "#ffffff",
    rows: [
      ["Jordan Ellis", "Our client, the tenant"],
      ["Harbor Point Properties", "Opposing party, the landlord"],
      ["Brandt & Lyle LLP", "Their counsel"],
      ["Dana Hale and Priya Shah", "Our team. Theo Brandt is walled off"],
    ],
  },
  {
    id: "papers",
    name: "Papers",
    line: "Every document, with who has it open.",
    tint: "#dfe8ff",
    rows: [
      ["Reply brief, draft 3", "Priya is editing", "Today"],
      ["Lease, signed copy", "22 pages, searchable", "Dec 3"],
      ["Letter to Harbor Point", "Approved and sent", "Dec 8"],
      ["Engagement letter", "Signed by Jordan", "Dec 2"],
    ],
  },
  {
    id: "dates",
    name: "Dates",
    line: "Counted from what started the clock.",
    tint: "#c6d6ff",
    rows: [
      ["Reply brief due", "Confirmed by Dana", "Jan 4"],
      ["Mediation", "Boston, with Harbor Point", "Jan 8"],
      ["Hearing", "Courtroom 6, 9:30 AM", "Jan 12"],
      ["Experts disclosed", "Waiting for a second lawyer", "Feb 8"],
    ],
  },
  {
    id: "discovery",
    name: "Discovery",
    line: "Each request on its own line, until it’s answered.",
    tint: "#a9c1ff",
    rows: [
      ["Request 1", "Rent ledger, 2023 to 2026", "Produced"],
      ["Request 4", "Entry logs for the unit", "Objected"],
      ["Request 7", "Letters to other tenants", "Overdue"],
      ["Request 9", "Insurance policy", "Produced"],
    ],
  },
  {
    id: "theory",
    name: "Theory",
    line: "What you say happened. Only the matter’s lawyers can read it.",
    tint: "#86a6ff",
    rows: [
      ["Harbor Point entered without notice", "Backed by the entry logs"],
      ["The 40 percent rise answered a complaint", "Backed by two emails"],
      ["Weak point", "The March letter does promise notice"],
      ["Changed December 18", "The earlier version is kept"],
    ],
  },
];

export function Drawer() {
  const [open, setOpen] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const f = FOLDERS[open]!;
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = (open + step + FOLDERS.length) % FOLDERS.length;
    setOpen(to);
    tabs.current[to]?.focus();
  };
  return (
    <section aria-labelledby="drawer-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="drawer-title" className={clsx(H2, "max-w-[15ch]")}>
            One drawer. <Soft>Nothing filed elsewhere.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>This is a whole lawsuit. Pull a folder forward and see what a matter keeps in Spector, without asking anyone where it is.</p>
        </div>
        <div className="mt-10 md:mt-14">
          <div role="tablist" aria-label="The Ellis matter" onKeyDown={onKey} className="flex items-end overflow-x-auto pr-2 [scrollbar-width:none]">
            {FOLDERS.map((x, i) => (
              <button
                key={x.id}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`folder-${x.id}`}
                aria-selected={i === open}
                aria-controls="folder-open"
                tabIndex={i === open ? 0 : -1}
                onClick={() => setOpen(i)}
                style={{ background: x.tint, zIndex: i === open ? 10 : 5 - i }}
                className={clsx(
                  "folder-tab relative shrink-0 px-7 text-[16px] font-medium text-[#14284a] transition-[height] duration-300 focus-visible:underline focus-visible:decoration-2 focus-visible:underline-offset-4 focus-visible:outline-none sm:px-10 sm:text-[18px]",
                  i > 0 && "-ml-3",
                  i === open ? "h-[62px]" : "h-[50px] hover:h-[56px]",
                )}
              >
                {x.name}
              </button>
            ))}
          </div>
          <div
            id="folder-open"
            role="tabpanel"
            aria-labelledby={`folder-${f.id}`}
            style={{ background: f.tint }}
            className="relative z-20 min-h-[430px] rounded-r-md rounded-b-md px-5 pt-9 pb-8 shadow-[0_44px_80px_-34px_rgb(10_34_120/0.5)] transition-colors duration-300 sm:px-12 sm:pt-12 sm:pb-12"
          >
            <p className="max-w-[26ch] text-[26px] leading-[1.15] font-medium tracking-[-0.035em] text-[#14284a] sm:text-[36px]">{f.line}</p>
            <ul className="mt-8 border-t border-[#14284a]/25">
              {f.rows.map(([a, b, c]) => (
                <li key={a} className="grid gap-x-8 gap-y-0.5 border-b border-[#14284a]/25 py-4 text-[16.5px] text-[#14284a] sm:grid-cols-[minmax(0,5fr)_minmax(0,5fr)_100px]">
                  <span className="font-medium">{a}</span>
                  <span>{b}</span>
                  <span className={clsx("sm:text-right", c === "Overdue" && "font-semibold")}>{c}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <SampleNote>The Ellis matter is a sample, and everyone in it is fictional.</SampleNote>
      </Shell>
    </section>
  );
}

/* ---------- Ask the matter ---------- */

const Mark = ({ children }: { children: ReactNode }) => <mark className="rounded-[3px] bg-[#cfe0ff] px-0.5 text-inherit">{children}</mark>;
const ASKS: { q: string; a: string; from: string; page: ReactNode }[] = [
  {
    q: "What did they promise about entry?",
    a: "24 hours’ written notice, except in an emergency.",
    from: "Letter from Harbor Point, March 3, page 2",
    page: (
      <>
        Our staff may need access for repairs from time to time. In every case <Mark>you will have twenty-four hours&rsquo; notice in writing, save in an emergency</Mark>. We ask that you keep the hallway clear.
      </>
    ),
  },
  {
    q: "When did Jordan first complain?",
    a: "February 11, by email, about two visits without notice.",
    from: "Email from Jordan Ellis, February 11",
    page: (
      <>
        Hello, <Mark>someone from your office was in my apartment again on Monday, and nobody told me. That&rsquo;s twice this month.</Mark> Can you please call me before anyone comes in?
      </>
    ),
  },
  {
    q: "How much did the rent go up?",
    a: "40 percent, from $1,900 to $2,660 a month.",
    from: "Notice of renewal, April 2, page 1",
    page: (
      <>
        The current term ends on June 30. <Mark>From July 1 the monthly rent will be $2,660 in place of $1,900.</Mark> Please sign and return the enclosed renewal by May 15.
      </>
    ),
  },
];

export function AskIt() {
  const [i, setI] = useState(0);
  const x = ASKS[i]!;
  return (
    <section aria-labelledby="ask-matter-title" className={SECTION_Y}>
      <Shell>
        <h2 id="ask-matter-title" className={clsx(H2, "max-w-[17ch]")}>
          Ask the file. <Soft>It shows you the page.</Soft>
        </h2>
        <div className="mt-10 grid gap-8 md:mt-14 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
          <div>
            <ul className="border-t border-line-strong">
              {ASKS.map((a, j) => (
                <li key={a.q} className="border-b border-line-strong">
                  <button
                    type="button"
                    aria-pressed={i === j}
                    onClick={() => setI(j)}
                    className={clsx("w-full rounded-sm py-5 text-left text-[22px] leading-[1.25] font-medium tracking-[-0.03em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta sm:text-[28px]", i === j ? "text-cta-ink" : "text-muted hover:text-ink")}
                  >
                    {a.q}
                  </button>
                </li>
              ))}
            </ul>
            <div aria-live="polite" className="mt-7 min-h-[110px]">
              <p className="flex items-center gap-2.5 text-[15px] font-semibold text-ink">
                <SpectorMark size={22} /> Spector
              </p>
              <p className="mt-3 max-w-[34ch] text-[20px] leading-[1.45] text-ink">{x.a}</p>
            </div>
          </div>
          <figure className="paper self-start px-7 py-9 sm:px-12 sm:py-14 lg:rotate-[1.2deg]">
            <blockquote className="font-serif text-[19px] leading-[1.75] text-ink sm:text-[21px]">{x.page}</blockquote>
            <figcaption className="mt-9 flex items-center gap-2 border-t border-line pt-4 text-[14.5px] text-ink-2">
              <FileText className="size-4 shrink-0" aria-hidden="true" /> {x.from}
            </figcaption>
          </figure>
        </div>
      </Shell>
    </section>
  );
}
