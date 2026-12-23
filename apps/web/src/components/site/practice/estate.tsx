import { clsx } from "clsx";
import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import type { PageQuestion } from "../product/pages";
import { MoreOfSpector, ProductPage } from "../product/shell";
import { FaqSection } from "../sections";
import { Clouds } from "../sky";
import { findTemplate, pagesOf, templatePath, TEMPLATES } from "../templates/catalog";
import { EstateHero, InFront, TheGifts, TheLine, WhoGetsWhat } from "./estate-hero";
import { Letter, Room, StillNamed } from "./estate-parts";
import "./estate.css";

const QUESTIONS: PageQuestion[] = [
  {
    q: "Can clients sign a will in Spector?",
    a: "No. The federal law on e-signatures leaves wills out, so a will is printed and signed in ink in front of the people your state asks for. Your engagement letter and fee agreement can be signed on a phone.",
  },
  {
    q: "Are the templates right for my state?",
    a: "They’re general forms in plain language, with a note wherever we know a state differs. The signing table on this page covers four states. Read each form against your own state’s law, and change what you need to.",
  },
  {
    q: "Can I use my own forms?",
    a: "Yes. Open a .docx in Docs with its formatting, work on it with comments and suggested changes, and download it as Word or PDF.",
  },
  {
    q: "Does it work out estate or inheritance tax?",
    a: "No. It keeps the inventory, the letters and the dates together. The tax is for you or the family’s accountant.",
  },
  {
    q: "What happens when a client dies?",
    a: "You open a matter for the estate beside the plan. The will, the inventory, the court’s dates and the list of what you’re still waiting for are all in it. The sample firm has one open, for Walter Greer.",
  },
];

/** Who needs which paper once it's signed. The papers are our own templates. */
const ENVELOPES: { to: string; so: string; papers: string[] }[] = [
  { to: "For the bank", so: "So June can pay the bills.", papers: ["power-of-attorney", "certificate-of-trust"] },
  { to: "For Dr. Nair", so: "So the right person decides.", papers: ["health-care-proxy", "hipaa-authorization"] },
  { to: "For June", so: "So she knows where to start.", papers: ["last-will", "digital-assets"] },
  { to: "For Anders", so: "So Biscuit is looked after.", papers: ["pet-trust"] },
  { to: "For the funeral home", so: "So nobody has to guess.", papers: ["funeral-wishes"] },
  { to: "For the county", so: "So the lake house goes to June.", papers: ["transfer-on-death-deed", "quitclaim-deed"] },
];

/** What's written on a paper that shows only its first line. */
const SHORT: Record<string, string> = { "power-of-attorney": "Power of attorney", "health-care-proxy": "Health care proxy", "hipaa-authorization": "HIPAA authorization" };

function Hero() {
  return (
    <EstateHero>
      <Clouds name="pricing" className="est-sky" />
      <TheLine />
      <Shell className="est-words">
        <div>
          <h1 id="page-title" className="text-[44px] leading-[1.02] font-semibold tracking-[-0.042em] text-ink sm:text-[60px]">
            Estate planning <br className="max-sm:hidden" />
            software that knows <br className="max-sm:hidden" />
            who gets the <InFront />
          </h1>
          <p className={clsx("mt-5 max-w-[34rem] text-[17px] leading-7 text-pretty text-ink-2 md:text-[18.5px] md:leading-[30px]")}>Draft the will, the trust and the powers of attorney, and keep them with everything else you know about the family.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/try/matters/greerestate" className={siteButton("secondary")}>
              Open a sample estate
            </Link>
          </div>
        </div>
        <TheGifts />
      </Shell>
    </EstateHero>
  );
}

function TheFile() {
  return (
    <section aria-labelledby="file-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="file-title" className={H2}>
            Walter died last spring. <br className="max-md:hidden" />
            <Soft>Is he still named anywhere?</Soft>
          </h2>
          <p className={clsx(LEDE, "lg:w-[480px] lg:shrink-0 lg:pb-1")}>People marry, move and die, and the papers they&rsquo;re named in don&rsquo;t notice. Ask, and Spector answers from the client&rsquo;s own file and shows you each line.</p>
        </div>
        <StillNamed />
        <SampleNote>The Greers and their papers are made up.</SampleNote>
      </Shell>
    </section>
  );
}

function TheRoom() {
  return (
    <section id="signing" aria-labelledby="room-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell className="est-room-grid">
        <div>
          <h2 id="room-title" className={H2}>
            Who has to be <Soft>in the room.</Soft>
          </h2>
          <p className={clsx(LEDE, "mt-5 max-w-[42ch]")}>A will can fail on a missing witness. Choose the paper and the state before you book the signing.</p>
        </div>
        <Room />
      </Shell>
      <Shell>
        <SampleNote>Read in each state&rsquo;s own code in December 2026. Other states have rules of their own.</SampleNote>
      </Shell>
    </section>
  );
}

function RightHands() {
  return (
    <section aria-labelledby="hands-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="hands-title" className={clsx(H2, "max-w-[15ch]")}>
            Then every paper <Soft>goes to someone.</Soft>
          </h2>
          <p className={clsx(LEDE, "lg:w-[480px] lg:shrink-0 lg:pb-1")}>Each of these is a free template, with notes on who signs it and where states differ. Fill it in on its page, or take it into Word.</p>
        </div>
        <ul className="est-envs">
          {ENVELOPES.map((e) => (
            <li key={e.to} className="est-env">
              <div className="est-env-face">
                <div>
                  <h3>{e.to}</h3>
                  <p>{e.so}</p>
                </div>
              </div>
              {e.papers.map((slug) => {
                const t = findTemplate(slug)!;
                const pages = pagesOf(t);
                return (
                  <Link key={slug} href={templatePath(t)} className="est-env-paper">
                    {SHORT[slug] ?? t.name}
                    <small>{pages === 1 ? "1 page" : `${pages} pages`}</small>
                  </Link>
                );
              })}
            </li>
          ))}
        </ul>
        <p className="mt-9 text-[16px] leading-7 text-ink-2">
          <Link href="/legal-templates/wills-health" className="font-medium text-cta-ink underline decoration-cta-ink/35 underline-offset-4 hover:decoration-current">
            See all {WILLS} wills and health templates
          </Link>
        </p>
      </Shell>
    </section>
  );
}

const WILLS = TEMPLATES.filter((t) => t.shelf.slug === "wills-health").length;

export function EstatePage() {
  return (
    <WhoGetsWhat>
      <ProductPage slug="estate-planning" questions={QUESTIONS} hero={<Hero />}>
        <TheFile />
        <TheRoom />
        <RightHands />
        <FaqSection
          questions={QUESTIONS}
          title={
            <>
              Before you <Soft>bring a plan in</Soft>
            </>
          }
          lead="What it does for a plan, and what stays with you, the client and a pen."
        />
        <MoreOfSpector current="estate-planning" />
        <ClosingCard
          titleId="closing-title"
          title={
            <>
              Start with the client <Soft>who keeps meaning to.</Soft>
            </>
          }
          lead="Add the will they signed years ago and ask who it names. That’s your first meeting, prepared."
          note={TRIAL_NOTE}
          picture={<Letter />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            <Link href="/try/matters/greerestate" className={siteButton("secondary")}>
              Open a sample estate
            </Link>
          </div>
        </ClosingCard>
      </ProductPage>
    </WhoGetsWhat>
  );
}
