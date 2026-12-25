import { clsx } from "clsx";
import { BadgeCheck, ChevronDown } from "lucide-react";
import { siteUrl } from "@/lib/site-url";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { breadcrumbs, jsonLd, SITE_PAGES } from "../site-pages";
import { LightTable } from "./light-table";
import { LookupHero } from "./lookup";
import { TILES } from "./map";
import { StartChecked } from "./start-checked";

/*
 * /check-a-lawyer (S16): look a lawyer up in their state's own record, what the record's words mean, then how Spector
 * does the same before listing anyone and what its mark does and doesn't say. The words' meanings follow the state
 * bars' own definitions (California, Washington, Idaho, Utah and D.C., read December 2026).
 */
export function CheckPage() {
  const { name, path, description } = SITE_PAGES.check;
  const url = new URL(path, siteUrl()).toString();
  const terms = {
    "@type": "DefinedTermSet",
    name: "What a lawyer’s record says",
    hasDefinedTerm: [{ word: "Active", means: ACTIVE }, ...OTHERS].map((x) => ({ "@type": "DefinedTerm", name: x.word, description: x.means })),
  };
  return (
    <HeroPage data={jsonLd([{ "@type": "WebPage", name, description, url }, breadcrumbs([name, path]), terms])} hero={<LookupHero />}>
      <OneWord />
      <HowWeCheck />
      <OurMark />
      <EveryRecord />
      <StartChecked />
    </HeroPage>
  );
}

const ACTIVE = "They may practice law in that state today.";
const OTHERS = [
  { word: "Inactive", means: "They kept the license but don’t practice there now, often by choice." },
  { word: "Suspended", means: "They may not practice for now. It can be discipline, or only unpaid dues or missed classes. Ask the bar which." },
  { word: "Disbarred", means: "The license was taken away. Some states say Revoked." },
  { word: "Resigned", means: "They gave the license up. Some do that while a complaint is open, so read the notes." },
  { word: "No record", means: "Try their full name, an earlier name, then other states. Still nothing? Ask for their bar number before you pay anything." },
];

/** The record, close up: one word of it matters. */
function OneWord() {
  return (
    <section aria-labelledby="word-title" className={clsx(SECTION_Y, "pt-10! md:pt-14!")}>
      <Shell>
        <h2 id="word-title" className={H2}>
          You&rsquo;re looking <Soft>for one word.</Soft>
        </h2>
        <div className="mt-9 grid gap-x-14 gap-y-10 md:mt-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)]">
          <div className="word-sheet">
            <div aria-hidden="true" className="word-record">
              <p>Admitted to practice 2014</p>
              <p>Registration no. 5318204</p>
              <p>
                Status <mark>Active</mark>
              </p>
              <p>Next registration June 2027</p>
            </div>
            <div className="word-caption">
              <p className="text-[18px] leading-[1.45] font-medium text-ink md:text-[20px]">
                <span className="sr-only">Active: </span>
                {ACTIVE}
              </p>
              <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-2">Some states write Eligible, Registered, Authorized or In good standing.</p>
            </div>
          </div>
          <div>
            <h3 className="text-[20px] leading-7 font-medium tracking-[-0.02em] text-ink">Any other word means not today.</h3>
            <dl className="mt-4 border-t border-line-strong">
              {OTHERS.map((x) => (
                <div key={x.word} className="grid gap-x-8 gap-y-1 border-b border-line-strong py-[18px] sm:grid-cols-[9.5rem_minmax(0,1fr)]">
                  <dt className="font-serif text-[25px] leading-7 tracking-[-0.015em] text-ink">{x.word}</dt>
                  <dd className="text-[15.5px] leading-[1.6] text-ink-2">{x.means}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Shell>
    </section>
  );
}

function HowWeCheck() {
  return (
    <section id="how" aria-labelledby="how-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="how-title" className={clsx(H2, "max-w-[15ch]")}>
            We do this <Soft>before we list anyone.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:w-[420px] lg:shrink-0 lg:pb-1")}>
            A person at Spector opens the state&rsquo;s record and compares three lines. If one is different, the page isn&rsquo;t listed. We never show the number.
          </p>
        </div>
        <div className="mt-9 md:mt-11">
          <LightTable />
        </div>
        <SampleNote>A sample check. Elena Park, the numbers and the record are invented.</SampleNote>
      </Shell>
    </section>
  );
}

const PARTS = [
  { words: "Bar admission", note: "They’re licensed to practice law. It isn’t a rating, and nobody can pay for it." },
  { words: "verified", note: "A person read the state’s own record. We don’t read it again by ourselves, so there’s a date." },
  { words: "in New York", note: "Only there. Someone licensed in two states has two checks." },
  { words: "on December 4, 2026", note: "What it said that day. Their page links to the record, so you can see what it says now." },
];

/** The mark a listed lawyer's page carries, taken apart. */
function OurMark() {
  return (
    <section aria-labelledby="mark-title" className={SECTION_Y}>
      <Shell>
        <h2 id="mark-title" className={H2}>
          Our mark, <Soft>word by word.</Soft>
        </h2>
        <div className="mark-room">
          <BadgeCheck aria-hidden="true" className="mark-badge" />
          <dl className="mark-line">
            {PARTS.map((p) => (
              <div key={p.words}>
                <dt>{p.words}</dt>
                <dd>{p.note}</dd>
              </div>
            ))}
          </dl>
        </div>
        <p className={clsx(LEDE, "max-w-[62ch]")}>
          It doesn&rsquo;t say how good they are, what they charge or whether anyone has complained. Some states list past discipline in the same record. For the rest, ask them.
        </p>
      </Shell>
    </section>
  );
}

/** Every address on the map as a plain link, for anyone who'd rather read down a list, and for search engines. */
function EveryRecord() {
  return (
    <section aria-label="Every state’s record" className="pb-4">
      <Shell>
        <details className="records group border-y border-line-strong">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-[20px] font-medium tracking-[-0.022em] text-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cta [&::-webkit-details-marker]:hidden">
            Every state&rsquo;s record, as a list
            <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <ul className="columns-1 gap-x-10 pb-6 sm:columns-2 lg:columns-3">
            {TILES.map((t) => (
              <li key={t.code} className="break-inside-avoid border-t border-line py-2.5">
                <a href={t.href} target="_blank" rel="noreferrer" className="text-[15.5px] font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
                  {t.name}
                  <span className="sr-only">, in a new tab</span>
                </a>
                <span className="mt-0.5 block text-[13.5px] leading-5 text-muted">Kept by {t.by}</span>
              </li>
            ))}
          </ul>
          <p className="pb-7 text-[14px] leading-6 text-muted">We don&rsquo;t have addresses yet for American Samoa, Guam, the Northern Mariana Islands, Puerto Rico or the U.S. Virgin Islands.</p>
        </details>
      </Shell>
    </section>
  );
}
