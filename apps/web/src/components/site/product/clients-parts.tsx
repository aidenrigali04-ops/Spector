"use client";

import { clsx } from "clsx";
import { CircleCheck, Lock, LockOpen, Search, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { siteButton } from "../buttons";

/* ---------- A conflict check the visitor can run ---------- */

interface Entry {
  name: string;
  /** What they are to the firm, in the product's own words (components/crm/conflict-hits.tsx). */
  what: string;
  opposed?: boolean;
}
const BOOK: Entry[] = [
  { name: "Harbor Point Properties", what: "Adverse party on Ellis lease dispute (2026-014)", opposed: true },
  { name: "Harbor Street Bakery", what: "Former client" },
  { name: "Marlowe Shipping", what: "Client" },
  { name: "Theo Brandt", what: "Formerly related party on Marlowe Shipping refinancing (2024-031)" },
  { name: "Brandt & Lyle LLP", what: "Opposing counsel on Ellis lease dispute (2026-014)", opposed: true },
  { name: "Nadia Reyes", what: "Deleted lead" },
  { name: "José Peña", what: "Former client" },
  { name: "Vance Construction", what: "Expert on Okafor site claim (2025-108)" },
];
const TRY = ["Harbor Point", "Brandt", "Jose Pena", "Maya Chen"];

/** Lower case, accents removed: as the product compares names. */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);

/** Entries that share a word with the name, most shared first. */
function search(name: string): Entry[] {
  const asked = words(name);
  if (!asked.length) return [];
  return BOOK.map((e) => ({ e, n: words(e.name).filter((w) => asked.some((a) => w.startsWith(a))).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .map((x) => x.e);
}

export function ConflictCheck() {
  const [name, setName] = useState("Harbor Point");
  const hits = search(name);
  const asked = words(name).length > 0;
  return (
    <section aria-labelledby="conflict-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <h2 id="conflict-title" className={clsx(H2, "max-w-[16ch]")}>
            Ask who they are <Soft>before you say yes.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:pb-1")}>Type a name as a new client would give it. Spector searches everyone your firm has represented, opposed or dealt with, before the record is saved.</p>
        </div>

        <label htmlFor="conflict-name" className="sr-only">
          A name to check
        </label>
        <div className="mt-10 flex items-center gap-4 border-b-2 border-ink pb-3 focus-within:border-cta sm:gap-6 md:mt-14">
          <Search className="size-7 shrink-0 text-ink sm:size-10" strokeWidth={1.75} aria-hidden="true" />
          <input
            id="conflict-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="off"
            spellCheck={false}
            placeholder="Type a name"
            className="w-full min-w-0 bg-transparent text-[34px] leading-[1.2] font-medium tracking-[-0.04em] text-ink outline-none placeholder:text-[#8a96a8] sm:text-[60px]"
          />
        </div>
        <ul aria-label="Names to try" className="mt-4 flex flex-wrap gap-2">
          {TRY.map((t) => (
            <li key={t}>
              <button
                type="button"
                aria-pressed={name === t}
                onClick={() => setName(t)}
                className={clsx("h-9 rounded-md px-3.5 text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta", name === t ? "bg-[#14284a] text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]")}
              >
                {t}
              </button>
            </li>
          ))}
        </ul>

        <div aria-live="polite" className="mt-8 min-h-[250px]">
          <p className={clsx("flex items-center gap-2.5 text-[17px] font-medium", hits.length ? "text-ink" : "text-ok")}>
            {hits.length ? <TriangleAlert className="size-5 text-warn-mark" aria-hidden="true" /> : asked ? <CircleCheck className="size-5 text-ok-mark" aria-hidden="true" /> : null}
            {hits.length ? `${hits.length} ${hits.length === 1 ? "record" : "records"} to look at` : asked ? "Nothing found. The search is kept with the new record." : ""}
          </p>
          <ul className="mt-4">
            {hits.map((h) => (
              <li key={h.name} className="grid gap-x-10 gap-y-1 border-t border-line-strong py-5 sm:grid-cols-2 sm:items-baseline">
                <span className="text-[22px] font-medium tracking-[-0.025em] text-ink">{h.name}</span>
                <span className={clsx("text-[16px]", h.opposed ? "font-medium text-warn" : "text-ink-2")}>{h.what}</span>
              </li>
            ))}
          </ul>
        </div>
        <SampleNote>A sample firm&rsquo;s records, all fictional. What you type stays on this page.</SampleNote>
      </Shell>
    </section>
  );
}

/* ---------- The matter that won't open early ---------- */

export function Gate() {
  const [cleared, setCleared] = useState(false);
  const [signed, setSigned] = useState(false);
  const [asked, setAsked] = useState(false);
  const ready = cleared && signed;
  const open = asked && ready;
  const why = !cleared && !signed ? "Its conflicts aren’t cleared, and the engagement letter isn’t signed." : !cleared ? "Its conflicts aren’t cleared." : "The engagement letter isn’t signed.";
  const rows: [string, string, boolean, (v: boolean) => void][] = [
    ["Conflicts cleared", "By a lawyer, with the search on record", cleared, setCleared],
    ["Engagement letter signed", "By the client and by the firm", signed, setSigned],
  ];
  return (
    <section aria-labelledby="gate-title" className={SECTION_Y}>
      <Shell className="grid items-center gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-20">
        <div className={clsx("rounded-[14px] p-7 transition-colors duration-500 sm:p-12 max-lg:order-2", open ? "bg-[#0a4fdc] text-white" : "bg-[#14284a] text-white")}>
          <div className="flex items-start justify-between gap-6">
            <div>
              <p className="text-[27px] leading-tight font-medium tracking-[-0.035em] sm:text-[34px]">Ellis lease dispute</p>
              <p className="mt-1.5 text-[16px] leading-6 text-white/85">Jordan Ellis, new client</p>
            </div>
            {open ? <LockOpen className="size-9 shrink-0" strokeWidth={1.6} aria-hidden="true" /> : <Lock className="size-9 shrink-0" strokeWidth={1.6} aria-hidden="true" />}
          </div>
          <ul className="mt-9 border-t border-white/25">
            {rows.map(([title, body, on, set]) => (
              <li key={title} className="border-b border-white/25">
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  onClick={() => {
                    set(!on);
                    setAsked(false);
                  }}
                  className="flex w-full items-center gap-5 rounded-sm py-5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[18px] leading-7 font-medium tracking-[-0.015em]">{title}</span>
                    <span className="block text-[15px] leading-6 text-white/85">{body}</span>
                  </span>
                  <span aria-hidden="true" className={clsx("relative h-8 w-[54px] shrink-0 rounded-lg transition-colors", on ? "bg-white" : "bg-white/25")}>
                    <span className={clsx("absolute top-1 size-6 rounded-md transition-[left,background-color]", on ? "left-[26px] bg-[#2457f5]" : "left-1 bg-white")} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
            <button type="button" onClick={() => setAsked(true)} className={siteButton("onBlue", "shrink-0")}>
              Open the matter
            </button>
            <p aria-live="polite" className="min-h-12 text-[15.5px] leading-6 text-white sm:flex sm:items-center">
              {open ? "It’s open. Time, documents and deadlines can go on it now." : asked ? why : ""}
            </p>
          </div>
        </div>
        <div>
          <h2 id="gate-title" className={H2}>
            Two things <Soft>before a matter opens.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[44ch]")}>
            Firms write this rule down and then a busy week gets in the way. Here it isn&rsquo;t a reminder. The matter doesn&rsquo;t open, whoever asks. Try it without the switches on.
          </p>
          <p className={clsx(LEDE, "mt-4 max-w-[44ch]")}>Add an opposing party later and the conflict check goes back to review.</p>
        </div>
      </Shell>
    </section>
  );
}
