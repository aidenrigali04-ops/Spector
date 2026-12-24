"use client";

import { clsx } from "clsx";
import { Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useMemo, useState, useSyncExternalStore } from "react";
import { Card, Title } from "./card";
import { Cover } from "./cover";
import { curly, FILTERS_FROM, PILLARS, SECTIONS, subjectAt, subjectHash, type ArticleCard, type Pillar, type Section } from "./sections";

const TABS: { section: Section; label: string }[] = [
  { section: "blog", label: "Everything" },
  { section: "templates", label: "Templates" },
  { section: "clauses", label: "Clauses" },
  { section: "compare", label: "Comparisons" },
];

/** The subject is kept in the address, so an article can link to it and going back from one finds it again. */
const onAddress = (heard: () => void) => {
  window.addEventListener("hashchange", heard);
  return () => window.removeEventListener("hashchange", heard);
};
function choose(p: Pillar | null) {
  window.history.replaceState(null, "", window.location.pathname + (p ? subjectHash(p) : ""));
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/** Every card is in the page from the start, so search engines read them all; typing or picking a subject narrows it. */
export function LibraryBrowser({ cards, section, open }: { cards: ArticleCard[]; section: Section; open: Section[] }) {
  const [text, setText] = useState("");
  const query = useDeferredValue(text).trim().toLowerCase();
  const tabs = TABS.filter((t) => open.includes(t.section));
  const filters = cards.length >= FILTERS_FROM;
  const pillars = filters ? (Object.keys(PILLARS) as Pillar[]).filter((p) => cards.some((c) => c.pillar === p)) : [];
  const asked = useSyncExternalStore(onAddress, () => subjectAt(window.location.hash), () => null);
  const pillar = asked && pillars.includes(asked) ? asked : null;
  const shown = useMemo(() => cards.filter((c) => (!pillar || c.pillar === pillar) && query.split(/\s+/).every((w) => `${c.title} ${c.standfirst} ${c.pillar}`.toLowerCase().includes(w))), [cards, pillar, query]);
  const lead = !query && !pillar && section === "blog" ? shown[0] : undefined;
  return (
    <>
      {tabs.length > 1 || filters ? (
        <div className="mt-10 flex flex-col gap-4 border-b border-line-strong pb-5 md:mt-14 lg:flex-row lg:items-center lg:justify-between">
          {pillars.map((p) => (
            // Where a link to the subject lands.
            <span key={p} id={subjectHash(p).slice(1)} className="absolute scroll-mt-28" />
          ))}
          {tabs.length > 1 ? (
            <nav aria-label="Sections" className="-mx-1 flex gap-1 overflow-x-auto px-1 py-1">
              {tabs.map((t) => (
                <Link key={t.section} href={SECTIONS[t.section].hub} aria-current={t.section === section ? "page" : undefined} className={clsx("shrink-0 rounded-md px-3.5 py-2 text-[15px] font-medium focus-visible:outline-2 focus-visible:outline-cta", t.section === section ? "bg-ink text-white" : "text-ink-2 hover:bg-white hover:text-ink")}>
                  {t.label}
                </Link>
              ))}
            </nav>
          ) : null}
          {filters ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="relative block">
                <span className="sr-only">Subject</span>
                <select value={pillar ?? ""} onChange={(e) => choose((e.target.value || null) as Pillar | null)} className="h-11 w-full rounded-md border border-line-strong bg-white px-3 text-[15px] text-ink focus-visible:outline-2 focus-visible:outline-cta sm:w-[210px]">
                  <option value="">All subjects</option>
                  {pillars.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="relative block">
                <span className="sr-only">Search the library</span>
                <Search aria-hidden="true" size={17} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
                <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search" className="h-11 w-full rounded-md border border-line-strong bg-white pr-3 pl-10 text-[15px] text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-cta sm:w-[250px]" />
              </label>
            </div>
          ) : null}
        </div>
      ) : null}
      <p role="status" className="sr-only">
        {shown.length === 1 ? "1 article" : `${shown.length} articles`}
      </p>
      {lead ? (
        <article className="mt-10">
          <Link href={lead.path} className="group grid items-center gap-x-12 gap-y-6 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <span className="block aspect-[8/5] overflow-hidden rounded-xl bg-[#0a4fc4]">
              <Cover slug={lead.slug} priority sizes="(max-width: 1023px) 92vw, 680px" className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.02] motion-reduce:transition-none" />
            </span>
            <span className="block">
              <h2 className="text-[32px] leading-[1.08] font-medium tracking-[-0.038em] text-balance text-ink group-hover:text-cta-ink md:text-[42px]"><Title>{lead.title}</Title></h2>
              <span className="mt-4 block text-[18px] leading-[1.55] text-pretty text-ink-2">{curly(lead.standfirst)}</span>
              <span className="mt-5 block text-[14.5px] text-ink-2">
                {SECTIONS[lead.section].one}, {lead.minutes} min
              </span>
            </span>
          </Link>
        </article>
      ) : null}
      {shown.length ? (
        <ul aria-label="Articles" className={clsx("grid gap-x-7 gap-y-12 sm:grid-cols-2 lg:grid-cols-3", lead ? "mt-16" : "mt-10")}>
          {shown.filter((c) => c !== lead).map((c) => (
            <Card key={c.path} card={c} />
          ))}
        </ul>
      ) : (
        <p className="mt-16 text-[18px] text-ink-2">Nothing here matches that. Try a shorter word, or choose another subject.</p>
      )}
    </>
  );
}
