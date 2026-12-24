"use client";

import { consultLine, practiceLabel } from "@spector/core";
import { clsx } from "clsx";
import Link from "next/link";
import { useState } from "react";
import { siteButton } from "@/components/site/buttons";
import type { DirectoryEntry } from "@/server/directory";
import { meetList, PublicPhoto, stateList } from "./person";

/** The firm's lawyers. When they do different things, a visitor says what they need and sees who does it. */
export function FirmLawyers({ lawyers, areas }: { lawyers: DirectoryEntry[]; areas: string[] }) {
  const [area, setArea] = useState<string | null>(null);
  // An area everyone does narrows nothing.
  const narrowing = lawyers.length > 1 ? areas.filter((a) => lawyers.some((l) => !l.content.practiceAreas?.includes(a))) : [];
  const shown = area ? lawyers.filter((l) => l.content.practiceAreas?.includes(area)) : lawyers;
  return (
    <section aria-labelledby="lawyers-title">
      <h2 id="lawyers-title" className="text-[30px] leading-[1.08] font-medium tracking-[-0.04em] text-ink md:text-[40px]">
        {lawyers.length === 1 ? "Who you’ll talk to" : "Who does what"}
      </h2>
      {narrowing.length > 1 ? (
        <div role="group" aria-label="What do you need help with?" className="mt-6 flex flex-wrap gap-2">
          {[null, ...narrowing].map((a) => (
            <button
              key={a ?? "all"}
              type="button"
              aria-pressed={area === a}
              onClick={() => setArea(a)}
              className={clsx(
                "h-11 rounded-md px-4 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta",
                area === a ? "bg-(--firm) text-white" : "bg-paper text-ink-2 ring-1 ring-line-strong ring-inset hover:text-ink",
              )}
            >
              {a ? practiceLabel(a) : "Everyone"}
            </button>
          ))}
        </div>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {area ? `${shown.length} ${shown.length === 1 ? "lawyer does" : "lawyers do"} ${practiceLabel(area).toLowerCase()}` : ""}
      </p>
      <ul className="mt-6 border-t border-line-strong md:mt-8">
        {shown.map((l) => (
          <Lawyer key={l.slug} lawyer={l} />
        ))}
      </ul>
    </section>
  );
}

function Lawyer({ lawyer: l }: { lawyer: DirectoryEntry }) {
  const c = l.content;
  const consult = consultLine(c.consultFee, c.consultMinutes);
  const others = c.languages?.filter((x) => x !== "English") ?? [];
  const facts = [
    c.practiceAreas?.map(practiceLabel).join(", "),
    others.length > 0 ? `Speaks ${others.join(" and ")}` : null,
    meetList(c.meets),
    l.admissions.length > 0 ? `Bar admission checked in ${stateList(l.admissions.map((a) => a.state))}` : null,
  ].filter(Boolean);
  return (
    <li className="grid gap-x-8 gap-y-5 border-b border-line-strong py-8 md:grid-cols-[112px_minmax(0,1fr)_auto] md:py-10">
      <PublicPhoto content={c} className="size-20 text-[24px] md:size-28 md:text-[32px]" />
      <div className="min-w-0">
        <h3 className="text-[24px] leading-tight font-medium tracking-[-0.035em] md:text-[28px]">
          <Link href={`/lawyers/${l.slug}`} className="text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta">
            {c.name}
          </Link>
        </h3>
        {c.headline ? <p className="mt-1.5 max-w-[42ch] text-[18px] leading-[1.45] tracking-[-0.01em] text-pretty text-ink">{c.headline}</p> : null}
        <ul className="mt-3 space-y-1 text-[15px] leading-6 text-ink-2">
          {facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col items-start gap-2 md:items-end">
        <Link href={`/lawyers/${l.slug}${l.open ? "#consult-title" : ""}`} className={siteButton(l.open ? "primary" : "secondary")} aria-label={l.open ? `Request a consultation with ${c.name}` : `See ${c.name}’s page`}>
          {l.open ? "Request a consultation" : "See their page"}
        </Link>
        <p className="text-[14.5px] text-ink-2">{l.open ? (consult ? `First meeting: ${consult.charAt(0).toLowerCase()}${consult.slice(1)}` : "Taking new clients") : "Not taking new clients"}</p>
      </div>
    </li>
  );
}
