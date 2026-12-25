"use client";

import { clsx } from "clsx";
import { Search } from "lucide-react";
import { useState } from "react";
import { siteButton } from "../buttons";
import { Face } from "../frame";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

/* ---------- The same search on both sides of a wall ---------- */

const FOUND: { name: string; what: string; ellis?: boolean }[] = [
  { name: "Harbor Point Properties", what: "Opposing party, Ellis lease dispute", ellis: true },
  { name: "Letter to Harbor Point", what: "Document, December 8", ellis: true },
  { name: "Mediation with Harbor Point", what: "January 8, on two calendars", ellis: true },
  { name: "Harbor Street Bakery", what: "Former client" },
];

function Side({ who, initials, tint, walled }: { who: string; initials: string; tint: "navy" | "grey"; walled: boolean }) {
  const rows = FOUND.filter((f) => !walled || !f.ellis);
  return (
    <div className="px-5 py-8 sm:px-12 sm:py-11">
      <p className="flex items-center gap-3 text-[16px] font-medium text-ink">
        <Face initials={initials} tint={tint} className="size-9! text-[12px]!" /> {who}
      </p>
      <p className="mt-6 flex h-12 items-center gap-3 border-b-2 border-ink text-[22px] font-medium tracking-[-0.03em] text-ink">
        <Search className="size-5 shrink-0" aria-hidden="true" /> harbor
      </p>
      <p className="mt-5 text-[14.5px] text-ink-2">
        {rows.length} {rows.length === 1 ? "result" : "results"}
      </p>
      <ul className="mt-2 min-h-[270px]">
        {rows.map((r) => (
          <li key={r.name} className="border-t border-line py-3.5">
            <b className="block text-[17px] leading-6 font-medium tracking-[-0.015em] text-ink">{r.name}</b>
            <span className="text-[15px] leading-6 text-ink-2">{r.what}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TheWall() {
  const [up, setUp] = useState(true);
  return (
    <section aria-labelledby="wall-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h2 id="wall-title" className={clsx(H2, "max-w-[16ch]")}>
              On the other side, <Soft>there is nothing to find.</Soft>
            </h2>
            <p className={clsx(LEDE, "mt-5 max-w-[54ch]")}>Theo worked for Harbor Point before joining the firm, which means a wall between Theo and the case against them. The same search, from both desks:</p>
          </div>
          <button type="button" onClick={() => setUp(!up)} className={siteButton(up ? "secondary" : "primary", "shrink-0 self-start lg:self-end")}>
            {up ? "Take the wall down" : "Put the wall up"}
          </button>
        </div>
        <div className="paper relative mt-10 grid overflow-hidden md:mt-12 md:grid-cols-2">
          <Side who="Dana, who runs the case" initials="DH" tint="navy" walled={false} />
          {/* The wall itself. */}
          <span
            aria-hidden="true"
            className={clsx(
              "bg-[#14284a] transition-[transform,opacity] duration-500 ease-out motion-reduce:transition-none max-md:h-3 max-md:w-full md:absolute md:inset-y-0 md:left-1/2 md:w-4 md:-translate-x-1/2",
              up ? "opacity-100" : "opacity-0 max-md:scale-x-0 md:scale-y-0",
            )}
          />
          <div aria-live="polite">
            <Side who="Theo, down the hall" initials="TB" tint="grey" walled={up} />
          </div>
        </div>
        <p className={clsx(LEDE, "mt-6 max-w-[66ch]")}>There&rsquo;s no locked row and no &ldquo;3 hidden results&rdquo; to wonder about. The database refuses before the page is made, so search, chat, reports and the calendar all give the same answer.</p>
        <SampleNote>A sample firm. Everyone here is fictional.</SampleNote>
      </Shell>
    </section>
  );
}

/* ---------- The record ---------- */

const LOG: { at: string; who: string; what: string; ai?: boolean }[] = [
  { at: "8:30 AM", who: "Dana Hale", what: "Signed in with a password and an emailed code" },
  { at: "9:12 AM", who: "Dana Hale", what: "Walled Theo Brandt off from the Ellis matter" },
  { at: "9:41 AM", who: "Spector", what: "Drafted the engagement letter, and held it for approval", ai: true },
  { at: "9:58 AM", who: "Dana Hale", what: "Approved the letter to Jordan Ellis" },
  { at: "11:20 AM", who: "Spector", what: "Checked four citations in the reply brief", ai: true },
  { at: "2:05 PM", who: "Lee Moran", what: "Exported the client list, 214 names" },
  { at: "4:12 PM", who: "Jordan Ellis", what: "Signed the engagement letter" },
];

export function Ledger() {
  const [only, setOnly] = useState<"all" | "ai">("all");
  return (
    <section aria-labelledby="ledger-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <h2 id="ledger-title" className={clsx(H2, "max-w-[15ch]")}>
            Monday, <Soft>exactly as it happened.</Soft>
          </h2>
          <div role="group" aria-label="Show" className="flex gap-2">
            {(
              [
                ["all", "Everyone"],
                ["ai", "Only Spector"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={only === id}
                onClick={() => setOnly(id)}
                className={clsx("h-11 rounded-md px-4 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta", only === id ? "bg-[#14284a] text-white" : "site-lift bg-paper text-ink hover:bg-[#f8faff]")}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <ol className="mt-10 border-t border-ink md:mt-12">
          {LOG.map((l) => {
            const quiet = only === "ai" && !l.ai;
            return (
              <li key={l.at} hidden={quiet} className="grid gap-x-8 gap-y-0.5 border-b border-line-strong py-5 sm:grid-cols-[110px_180px_minmax(0,1fr)] sm:items-baseline">
                <span className="text-[16px] text-muted tabular-nums">{l.at}</span>
                <span className={clsx("text-[17px] font-medium", l.ai ? "text-cta-ink" : "text-ink")}>{l.who}</span>
                <span className="text-[19px] leading-[1.4] tracking-[-0.02em] text-ink">{l.what}</span>
              </li>
            );
          })}
        </ol>
        <p className={clsx(LEDE, "mt-6 max-w-[62ch]")}>Owners and admins can read the record. Nobody can edit it, and Spector&rsquo;s own work is written in it beside everyone else&rsquo;s.</p>
      </Shell>
    </section>
  );
}
