import { parseDirectoryQuery } from "@spector/core";
import { clsx } from "clsx";
import { BadgeCheck } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { LawyerRow } from "@/components/directory/lawyer-results";
import { barLookup } from "@/lib/bar-lookup";
import { listedStates, searchDirectory } from "@/server/directory";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS } from "../links";
import { aLawyer, FIND_AREAS, FIND_STATES, findPath, practiceName, type FindArea, type FindState } from "./areas";
import { Days } from "./clock";
import { Costs } from "./costs";
import { Drawer } from "./drawer";
import { PrintButton } from "./folder-hands";
import { FindHero } from "./hero";
import { findData } from "./meta";

const LINK = "font-medium text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta";
const ON_DARK = "font-medium underline decoration-white/50 underline-offset-4 hover:decoration-white";
const LEGAL_AID = "https://www.lsc.gov/about-lsc/what-legal-aid/i-need-legal-help";
const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/**
 * /find-a-lawyer/family and the rest (S17): one page for each kind of lawyer, for someone who has never hired one. What
 * to bring, who's listed, whether they need one, how long they have, what it costs and what to ask. The words are in
 * areas.ts.
 */
export function FindPage({ area }: { area: FindArea }) {
  return (
    <HeroPage data={findData(area)} hero={<FindHero area={area} />} samples={false}>
      <Listed area={area} />
      <NeedOne area={area} />
      <HowLong area={area} />
      <WhatItCosts area={area} />
      <AskThese area={area} />
      <OtherKinds area={area} />
      <ForLawyers area={area} />
      <PrintSheet area={area} />
    </HeroPage>
  );
}

/** /find-a-lawyer/family/new-york: the same folder, then only what's particular to the state. */
export function FindStatePage({ area, state }: { area: FindArea; state: FindState }) {
  return (
    <HeroPage data={findData(area, state)} hero={<FindHero area={area} state={state} />} samples={false}>
      <Listed area={area} state={state} />
      <StateRecord area={area} state={state} />
      <OtherKinds area={area} state={state} />
      <ForLawyers area={area} />
      <PrintSheet area={area} />
    </HeroPage>
  );
}

/** Who's in the directory for this, in the directory's own rows. */
function Listed({ area, state }: { area: FindArea; state?: FindState }) {
  return (
    <section aria-labelledby="listed-title" className="pt-8 pb-16 md:pt-10 md:pb-[68px]">
      <Shell>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="listed-title" className={H2}>
            {capital(area.word)} lawyers <Soft>{state ? `in ${state.name}.` : "on Spector."}</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:w-[400px] lg:shrink-0 lg:pb-1")}>
            We check each one&rsquo;s bar admission with the state first. Nobody pays to be listed, or to be higher.{" "}
            <Link href={SITE_LINKS.howWeCheck} className={LINK}>
              See how
            </Link>
          </p>
        </div>
        <div className="mt-8 md:mt-10">
          <Suspense
            fallback={
              <div aria-busy="true" className="site-card h-[340px] rounded-[20px]">
                <span className="sr-only">Loading</span>
              </div>
            }
          >
            <People area={area} state={state} />
          </Suspense>
        </div>
      </Shell>
    </section>
  );
}

const SHOWN = 4;

async function People({ area, state }: { area: FindArea; state?: FindState }) {
  await connection();
  const [{ entries, total }, states] = await Promise.all([searchDirectory("lawyer", parseDirectoryQuery({ area: area.id, state: state?.code }, "lawyer")), listedStates(area.id)]);
  if (total === 0) return <NobodyYet area={area} state={state} />;
  return (
    <>
      <ul className="site-card overflow-hidden rounded-[20px]">
        {entries.slice(0, SHOWN).map((e) => (
          <LawyerRow key={e.slug} entry={e} />
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-[15px] text-ink-2">
        {total <= SHOWN && state ? (
          <Link href={`/lawyers?area=${area.id}`} className={siteButton("secondary")}>
            {capital(area.word)} lawyers in every state
          </Link>
        ) : (
          <Link href={`/lawyers?area=${area.id}${state ? `&state=${state.code}` : ""}`} className={siteButton("secondary")}>
            {total > SHOWN ? `See all ${total}` : "Narrow it down"}
          </Link>
        )}
        {!state && states.length > 1 ? (
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            Only in
            {FIND_STATES.filter((s) => states.includes(s.code)).map((s) => (
              <Link key={s.code} href={findPath(area, s)} className={LINK}>
                {s.name}
              </Link>
            ))}
          </p>
        ) : null}
      </div>
    </>
  );
}

/** When there's nobody to show, three ways on that don't depend on us. */
function NobodyYet({ area, state }: { area: FindArea; state?: FindState }) {
  const ways: { title: string; body: string; link?: ReactNode }[] = [
    { title: "Ask the state bar", body: "Most state bars will refer you to someone who does this. Look for “lawyer referral” on their site." },
    {
      title: "If money is short",
      body: "Legal aid is free if you qualify, and there’s an office for every part of the country.",
      link: (
        <a href={LEGAL_AID} className={LINK}>
          Find legal aid near you
        </a>
      ),
    },
    {
      title: "Have a name already?",
      body: "See if they’re licensed, in the state’s own record.",
      link: (
        <Link href={SITE_LINKS.checkLawyer} className={LINK}>
          Check a lawyer
        </Link>
      ),
    },
  ];
  return (
    <div className="site-card overflow-hidden rounded-[20px]">
      <p className="max-w-[34em] px-6 py-7 text-[20px] leading-[1.4] font-medium tracking-[-0.02em] text-pretty text-ink sm:px-8 sm:py-8 sm:text-[22px]">
        Nobody&rsquo;s listed for {area.word}
        {state ? ` in ${state.name}` : ""} yet. The directory is new, and lawyers join as we check them. Until then:
      </p>
      <ul className="grid border-t border-line md:grid-cols-3">
        {ways.map((w) => (
          <li key={w.title} className="border-line px-6 py-6 not-first:border-t sm:px-8 md:not-first:border-t-0 md:not-first:border-l">
            <h3 className="text-[16.5px] leading-6 font-medium tracking-[-0.012em] text-ink">{w.title}</h3>
            <p className="mt-1.5 text-[15px] leading-[1.6] text-ink-2">{w.body}</p>
            {w.link ? <p className="mt-2.5 text-[15px]">{w.link}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 911 and the hotline can be pressed. */
function WithNumbers({ text }: { text: string }) {
  return text.split(/(911|1-800-799-7233)/).map((part, i) =>
    i % 2 ? (
      <a key={part} href={part === "911" ? "tel:911" : "tel:+18007997233"} className={clsx(ON_DARK, "whitespace-nowrap")}>
        {part}
      </a>
    ) : (
      part
    ),
  );
}

/** Five situations, each lying over the last, deeper in color and larger the sooner it needs someone. */
function NeedOne({ area }: { area: FindArea }) {
  return (
    <section aria-labelledby="need-title" className={SECTION_Y}>
      <Shell>
        <h2 id="need-title" className={H2}>
          Do you need {aLawyer(area)}? <Soft>The deeper, the sooner.</Soft>
        </h2>
        <dl className="depth">
          {area.need.map(([when, then]) => (
            <div key={when}>
              <dt>{when}</dt>
              <dd>
                <WithNumbers text={then} />
              </dd>
            </div>
          ))}
        </dl>
      </Shell>
    </section>
  );
}

/** The time limit people miss: as days you can use up, or as the one sentence that matters. */
function HowLong({ area }: { area: FindArea }) {
  const { big, said, body, blocks, source } = area.clock;
  const read = (
    <a href={source.href} target="_blank" rel="noreferrer" className={blocks ? LINK : ON_DARK}>
      {source.name}
      <span className="sr-only">, in a new tab</span>
    </a>
  );
  return (
    <section aria-labelledby="clock-title" className={SECTION_Y}>
      <Shell>
        {blocks ? (
          <>
            <h2 id="clock-title" className="sr-only">
              How long you have: {big}
            </h2>
            <Days big={big} blocks={blocks}>
              <p className="mt-5 max-w-[40ch] text-[17px] leading-[1.6] text-pretty text-ink-2">
                {body}
              </p>
              <p className="mt-4 text-[14.5px] text-muted">From {read}</p>
            </Days>
          </>
        ) : (
          <div className="clock-say">
            <h2 id="clock-title">{said ? <q>{big}</q> : big}</h2>
            <div>
              <p>{body}</p>
              <p className="mt-4 text-[14.5px]">From {read}</p>
            </div>
          </div>
        )}
      </Shell>
    </section>
  );
}

function WhatItCosts({ area }: { area: FindArea }) {
  return (
    <section aria-labelledby="cost-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="cost-title" className={H2}>
            What it costs, <Soft>and how they charge.</Soft>
          </h2>
          <p className={clsx(LEDE, "max-w-[46ch] lg:w-[440px] lg:shrink-0 lg:pb-1")}>{area.cost}</p>
        </div>
        <Costs fees={area.fees} />
        <p className="mt-4 text-[13px] text-muted">The amounts are made-up examples, not prices.</p>
      </Shell>
    </section>
  );
}

/** The sheet itself: a question, and lines to write the answer on. */
function AskThese({ area }: { area: FindArea }) {
  return (
    <section aria-labelledby="ask-title" className={SECTION_Y}>
      <Shell className="ask-grid">
        <div>
          <h2 id="ask-title" className={H2}>
            Ask these. <Soft>Write down what they say.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[38ch]")}>Put the same questions to two lawyers, then lay the sheets side by side. What to bring is printed on it too.</p>
          <PrintButton className={siteButton("primary", "mt-7 cursor-pointer")}>Print the sheet</PrintButton>
        </div>
        <ol className="ask-sheet">
          {area.ask.map((q) => (
            <li key={q}>{q}</li>
          ))}
        </ol>
      </Shell>
    </section>
  );
}

/** What a state's page adds: that state's own record of who may practice there, and the way back to the general page. */
function StateRecord({ area, state }: { area: FindArea; state: FindState }) {
  const record = barLookup(state.code);
  return (
    <section aria-labelledby="record-title" className={SECTION_Y}>
      <Shell>
        <div className="clock-say">
          <h2 id="record-title">Licensed in {state.name}?</h2>
          <div>
            <p>
              {record.official
                ? "Whoever you’re thinking of, look them up in the state’s own record before you pay them. It takes a minute."
                : "Whoever you’re thinking of, ask the state’s bar whether they’re licensed before you pay them."}
            </p>
            <p className="mt-4 text-[15px]">
              {record.official ? (
                <a href={record.href} target="_blank" rel="noreferrer" className={ON_DARK}>
                  Open {state.name}&rsquo;s record
                  <span className="sr-only">, in a new tab</span>
                </a>
              ) : (
                <Link href={SITE_LINKS.checkLawyer} className={ON_DARK}>
                  Check a lawyer
                </Link>
              )}
            </p>
          </div>
        </div>
        <p className="mt-6 text-[16px] leading-[1.6] text-ink-2">
          Never hired one before?{" "}
          <Link href={findPath(area)} className={LINK}>
            Whether you need {aLawyer(area)}, how long you have and what it costs
          </Link>
        </p>
      </Shell>
    </section>
  );
}

/** The other kinds of lawyer, as the tabs of a full drawer. In a state, each one stays in that state. */
function OtherKinds({ area, state }: { area: FindArea; state?: FindState }) {
  return (
    <section aria-labelledby="others-title" className={SECTION_Y}>
      <Shell>
        <h2 id="others-title" className={H2}>
          Is it something else? <Soft>Pull another folder.</Soft>
        </h2>
        <Drawer label="Other kinds of lawyer" areas={FIND_AREAS.filter((a) => a.id !== area.id)} state={state}>
          <Link href={state ? `/lawyers?state=${state.code}` : SITE_LINKS.directory} className={siteButton("onBlue")}>
            {state ? `Every lawyer in ${state.name}` : "Every lawyer, in one list"}
          </Link>
        </Drawer>
        <p className="mt-5 max-w-[78ch] text-[13px] leading-5 text-muted">
          This is general information, not legal advice, and states differ. Ask a lawyer about your own case. The people and companies on the papers are made up.
        </p>
      </Shell>
    </section>
  );
}

/** For the lawyer who lands here: the place in the list that would be theirs. */
function ForLawyers({ area }: { area: FindArea }) {
  const name = practiceName(area).toLowerCase();
  return (
    <ClosingCard
      titleId="lawyers-title"
      title={
        <>
          Practice {/law$/.test(name) ? name : `${name} law`}? <Soft>Be found here.</Soft>
        </>
      }
      lead="Make a free page with what you do, what you charge and how you meet. Once we’ve checked your bar admission, it’s listed."
      note="Free. No card, and nobody pays to be higher."
      picture={<YourRow area={area} />}
    >
      <Link href={SITE_LINKS.claimSignUp} className={siteButton("primary", "mt-7")}>
        Create free profile
      </Link>
    </ClosingCard>
  );
}

function YourRow({ area }: { area: FindArea }) {
  return (
    <div className="px-6 pt-7 sm:px-8 sm:pt-9">
      <p className="text-[19px] leading-7 font-medium tracking-[-0.02em] text-ink">{capital(area.word)} lawyers</p>
      <div className="mt-4 flex items-start gap-4 border-t border-line pt-6">
        <span aria-hidden="true" className="grid size-[68px] shrink-0 place-items-center rounded-full border-[1.5px] border-dashed border-[#8ea6de] bg-[#f4f7ff] text-[15px] font-medium text-cta-ink">
          You
        </span>
        <div className="min-w-0">
          <p className="text-[21px] leading-7 font-semibold tracking-[-0.022em] text-ink">Your name</p>
          <p className="text-[14.5px] text-muted">Your firm, your city</p>
          <p className="mt-2.5 text-[16px] leading-[1.45] text-ink">What you do, in one plain sentence.</p>
          <p className="mt-2.5 flex items-start gap-1.5 text-[14px] leading-5 text-ink-2">
            <BadgeCheck aria-hidden="true" className="mt-px size-[18px] shrink-0 text-cta" /> Bar admission verified in your state
          </p>
        </div>
      </div>
      <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-line pt-5 pb-8 max-sm:hidden">
        {[
          ["First consultation", "Free, or your price"],
          ["Charges", "Your way"],
          ["Meets", "Video, phone, in person"],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-[13px] text-muted">{k}</dt>
            <dd className="mt-0.5 text-[14.5px] leading-5 font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The one page the Print buttons print, and nothing else of the page with it. */
function PrintSheet({ area }: { area: FindArea }) {
  return (
    <div className="find-print">
      <h1>First meeting with {aLawyer(area)}</h1>
      <h2>Bring</h2>
      <ul>
        {area.papers.map((p) => (
          <li key={p.name}>
            <b>{p.name}.</b> {p.why}
          </li>
        ))}
      </ul>
      <h2>Ask, and write down what they say</h2>
      <ol>
        {area.ask.map((q) => (
          <li key={q}>{q}</li>
        ))}
      </ol>
      <p>General information, not legal advice. From Spector.</p>
    </div>
  );
}
