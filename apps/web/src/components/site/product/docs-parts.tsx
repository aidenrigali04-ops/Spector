"use client";

import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- Clauses that number themselves ---------- */

interface Clause {
  id: string;
  title: string;
  subs: string[];
}
const CLAUSES: Clause[] = [
  { id: "term", title: "Term", subs: ["The lease runs for five years.", "It ends on December 31, 2030."] },
  { id: "rent", title: "Rent", subs: ["Base rent is $6,200 a month.", "It’s due on the first business day."] },
  { id: "repairs", title: "Repairs", subs: ["The Landlord keeps the roof and structure sound."] },
  { id: "renewal", title: "Renewal", subs: ["The Tenant may renew once, for five years.", "Notice is due 90 days before the end."] },
];

export function Numbering() {
  const [list, setList] = useState(CLAUSES);
  const [said, say] = useState("");
  const move = (i: number, by: 1 | -1) => {
    const next = [...list];
    const [c] = next.splice(i, 1);
    next.splice(i + by, 0, c!);
    setList(next);
    say(`${c!.title} is now section ${i + by + 1}.`);
  };
  const act = "grid size-9 place-items-center rounded-md text-ink-2 hover:bg-[#e6edff] hover:text-cta-ink disabled:opacity-30 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-cta";
  return (
    <section aria-labelledby="number-title" className={SECTION_Y}>
      <Shell className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 id="number-title" className={H2}>
            Move a clause. <br />
            <Soft>The numbers follow.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[40ch]")}>
            Numbers are worked out from the document, never typed. Move, delete or add a section and everything after it is right again, in 1.1, (a), (i) or outline style.
          </p>
          <button
            type="button"
            onClick={() => {
              setList(CLAUSES);
              say("The clauses are back in their first order.");
            }}
            disabled={list === CLAUSES}
            className={siteButton("secondary", "mt-7 disabled:text-muted disabled:shadow-none")}
          >
            Put them back
          </button>
          <p aria-live="polite" className="mt-3 min-h-6 text-[14.5px] text-ink-2">
            {said}
          </p>
        </div>
        <ol className="flex flex-col">
          {list.map((c, i) => (
            <li key={c.id} className="group border-t border-line-strong py-6 last:border-b">
              <div className="flex items-start gap-4 sm:gap-7">
                <span className="w-11 shrink-0 font-serif text-[40px] leading-[1.05] tracking-[-0.03em] text-cta tabular-nums sm:w-16 sm:text-[56px]">{i + 1}.</span>
                <div className="min-w-0 flex-1 font-serif">
                  <h3 className="text-[22px] leading-[1.3] font-semibold tracking-[-0.015em] text-ink sm:pt-2 sm:text-[26px]">{c.title}</h3>
                  {c.subs.map((s, j) => (
                    <p key={s} className="mt-2 flex gap-3 text-[16.5px] leading-[1.6] text-ink-2">
                      <span className="shrink-0 text-cta-ink tabular-nums">
                        {i + 1}.{j + 1}
                      </span>
                      {s}
                    </p>
                  ))}
                </div>
                <div className="flex shrink-0 max-sm:flex-col">
                  <button type="button" aria-label={`Move ${c.title} up`} disabled={i === 0} onClick={() => move(i, -1)} className={act}>
                    <ArrowUp className="size-4.5" />
                  </button>
                  <button type="button" aria-label={`Move ${c.title} down`} disabled={i === list.length - 1} onClick={() => move(i, 1)} className={act}>
                    <ArrowDown className="size-4.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${c.title}`}
                    disabled={list.length === 1}
                    onClick={() => {
                      setList(list.filter((x) => x.id !== c.id));
                      say(`${c.title} is gone, and the rest are renumbered.`);
                    }}
                    className={act}
                  >
                    <Trash2 className="size-4.5" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

/* ---------- A document's versions, on one slider ---------- */

const New = ({ children }: { children: ReactNode }) => <span className="rounded-[4px] bg-[#dcf5e6] box-decoration-clone px-1 text-[#0d6b3a]">{children}</span>;
const VERSIONS: { when: string; who: string; name: string; text: ReactNode }[] = [
  { when: "Mon 10:05", who: "Priya Shah", name: "First draft", text: "The Tenant may end this lease early." },
  {
    when: "Mon 4:30",
    who: "Dana Hale",
    name: "Adds a notice period",
    text: (
      <>
        The Tenant may end this lease early <New>by giving 90 days&rsquo; written notice</New>.
      </>
    ),
  },
  {
    when: "Wed 9:12",
    who: "Priya Shah",
    name: "Sent to Harbor Point",
    text: (
      <>
        The Tenant may end this lease early by giving 90 days&rsquo; written notice <New>and paying two months&rsquo; rent</New>.
      </>
    ),
  },
  {
    when: "Fri 2:47",
    who: "Dana Hale",
    name: "After the call with their counsel",
    text: (
      <>
        The Tenant may end this lease early by giving <New>60&nbsp;days&rsquo;</New> written notice and paying <New>one&nbsp;month&rsquo;s</New> rent.
      </>
    ),
  },
];

export function Versions() {
  const [i, setI] = useState(VERSIONS.length - 1);
  const v = VERSIONS[i]!;
  return (
    <section aria-labelledby="versions-title" className={SECTION_Y}>
      <Shell>
        <h2 id="versions-title" className={clsx(H2, "max-w-[18ch]")}>
          Who changed that, <Soft>and when?</Soft>
        </h2>
        <p className={clsx(LEDE, "mt-5 max-w-[52ch]")}>Every version is kept. Name the ones that matter, compare any two, and restore one without losing the rest. Slide back through this clause.</p>
        <p aria-live="polite" className="mt-10 min-h-[8.4em] font-serif text-[27px] leading-[1.4] tracking-[-0.018em] text-ink sm:min-h-[5.6em] sm:text-[38px] md:mt-14 lg:min-h-[4.2em] lg:text-[48px]">
          {v.text}
        </p>
        <div className="mt-6">
          <input type="range" min={0} max={VERSIONS.length - 1} step={1} value={i} onChange={(e) => setI(Number(e.target.value))} aria-label="Version" aria-valuetext={`${v.name}, ${v.who}, ${v.when}`} className="scrub" />
          <ol className="relative mt-4 hidden h-12 sm:block">
            {VERSIONS.map((x, j) => (
              <li key={x.when} className={clsx("absolute top-0 w-[27%]", j === 0 ? "left-0" : j === VERSIONS.length - 1 ? "right-0 text-right" : "-translate-x-1/2 text-center")} style={j > 0 && j < VERSIONS.length - 1 ? { left: `${(j / (VERSIONS.length - 1)) * 100}%` } : undefined}>
                <span className={clsx("block text-[15px] font-medium", j === i ? "text-ink" : "text-muted")}>{x.name}</span>
                <span className="text-[14px] text-muted">
                  {x.who}, {x.when}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-[15px] text-ink-2 sm:hidden">
            <b className="font-medium text-ink">{v.name}</b>, {v.who}, {v.when}
          </p>
        </div>
      </Shell>
    </section>
  );
}
